import os
import secrets
import uuid
import string
import httpx
import asyncio
import tempfile
import time
import glob
import re
from typing import List, Optional, Dict, Any
from fastapi import FastAPI, UploadFile, File, Form, HTTPException, Depends, Header, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from dotenv import load_dotenv
from contextlib import asynccontextmanager

from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded
import base64
from datetime import datetime, timezone
import json
import redis
from rq import Queue
from rq.job import Job

# Import utilities
from utils.ai import get_chat_reply, get_mattering_opposition, AIBusyError, AITransientError
from utils import ai, pipeline, storage, supa
from research_api import build_router as build_research_router, sweeper_loop

load_dotenv()

SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_SERVICE_ROLE_KEY = os.getenv("SUPABASE_SERVICE_ROLE_KEY")

AUDIO_MAX_AGE = 12 * 3600  # keep uploaded audio until processed (max 12h)

async def temp_file_reaper():
    """Periodically clean up orphaned audio files.

    Files are normally deleted as soon as they are transcribed. This only removes
    leftovers. (It used to delete files after 10 minutes, which destroyed the
    recordings of students still waiting in a long queue.)
    """
    while True:
        await asyncio.sleep(600)
        now = time.time()
        for f in glob.glob(os.path.join(pipeline.AUDIO_DIR, "*")):
            try:
                if now - os.path.getmtime(f) > AUDIO_MAX_AGE:
                    os.unlink(f)
            except OSError:
                pass

@asynccontextmanager
async def lifespan(app: FastAPI):
    print("FastAPI Application Starting up...")
    # local_address="0.0.0.0" forces IPv4. Some networks advertise IPv6 but can't
    # actually route it; browsers fall back to IPv4 silently, Python does not,
    # which shows up as ConnectTimeout when talking to Supabase.
    force_ipv4 = os.getenv("FORCE_IPV4", "true").lower() == "true"
    app.state.http_client = httpx.AsyncClient(
        timeout=httpx.Timeout(30.0, connect=10.0),
        limits=httpx.Limits(max_keepalive_connections=20, max_connections=50),
        transport=httpx.AsyncHTTPTransport(local_address="0.0.0.0", retries=2) if force_ipv4 else None,
        event_hooks=supa.schema_hooks(is_async=True),
    )
    reaper_task = asyncio.create_task(temp_file_reaper())
    research_task = asyncio.create_task(sweeper_loop(research_q_transcribe, research_q_score))
    yield
    reaper_task.cancel()
    research_task.cancel()
    await app.state.http_client.aclose()

app = FastAPI(title="English speaking assessment platform API", lifespan=lifespan)

def get_user_id(request: Request) -> str:
    auth = request.headers.get("Authorization")
    if auth and auth.startswith("Bearer "):
        token = auth.split(" ")[1]
        try:
            payload_b64 = token.split(".")[1]
            payload_b64 += "=" * ((4 - len(payload_b64) % 4) % 4)
            payload = json.loads(base64.urlsafe_b64decode(payload_b64).decode("utf-8"))
            if "sub" in payload:
                return f"user:{payload['sub']}"
        except Exception:
            pass
    return get_remote_address(request)

limiter = Limiter(key_func=get_user_id)
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

redis_url = os.getenv("REDIS_URL", "redis://localhost:6379")
redis_kwargs = {}
if redis_url.startswith('rediss://'):
    redis_kwargs['ssl_cert_reqs'] = None
redis_conn = redis.from_url(redis_url, **redis_kwargs)
transcribe_queue = Queue('transcribe', connection=redis_conn)
grade_queue = Queue('grade', connection=redis_conn)

# Enable CORS for frontend requests
allowed_origins_str = os.getenv("ALLOWED_ORIGINS", "http://localhost:5173")
allowed_origins = [origin.strip() for origin in allowed_origins_str.split(",")]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Middleware to handle Chrome Private Network Access (PNA) preflight requests.
# HF Spaces returns fd00:: IPv6 addresses (private range), which triggers Chrome's
# CORS-RFC1918 check. This raw ASGI middleware injects the required response header
# at the protocol level, which is more reliable than BaseHTTPMiddleware.
class PrivateNetworkAccessMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def send_with_pna(message):
            if message["type"] == "http.response.start":
                headers = list(message.get("headers", []))
                headers.append((b"access-control-allow-private-network", b"true"))
                message["headers"] = headers
            await send(message)

        await self.app(scope, receive, send_with_pna)

app.add_middleware(PrivateNetworkAccessMiddleware)

# --- API Schemas ---

class GradeRequest(BaseModel):
    mode: str  # "read_aloud" | "qa" | "conversation" | "debate"
    transcript: Optional[str] = None
    source_text: Optional[str] = None      # Required for read_aloud
    question: Optional[str] = None         # Required for qa
    messages: Optional[List[dict]] = None  # Required for conversation
    motion: Optional[str] = None           # Required for debate
    role: Optional[str] = None             # Required for debate


class ChatReplyRequest(BaseModel):
    messages: List[dict]


class MatteringOppositionRequest(BaseModel):
    motion: str
    role: str
    argument: str

UUID_RE = re.compile(r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")

def _require_uuid(value: str, what: str) -> str:
    """Ids go into PostgREST query strings: accept real UUIDs only."""
    if not isinstance(value, str) or not UUID_RE.match(value):
        raise HTTPException(status_code=400, detail=f"Invalid {what}.")
    return value

def _service_headers() -> dict:
    return {
        "apikey": SUPABASE_SERVICE_ROLE_KEY,
        "Authorization": f"Bearer {SUPABASE_SERVICE_ROLE_KEY}",
        "Content-Type": "application/json",
    }

def _starting_password(school_id: str) -> str:
    """A random first password (see supa.starting_password); never the School ID."""
    return supa.starting_password()

class StudentEnrollInfo(BaseModel):
    fullName: str
    schoolId: str

class BulkEnrollRequest(BaseModel):
    classId: str
    classCode: str
    students: List[StudentEnrollInfo]

class UnenrollRequest(BaseModel):
    studentId: str
    classId: str

class DeleteClassRequest(BaseModel):
    classId: str

class ResetPasswordRequest(BaseModel):
    studentId: str
    classId: str
    schoolId: str

async def _verify_token(authorization: Optional[str], request: Request):
    """Shared token verification logic — validates JWT against Supabase Auth API."""
    if not authorization:
        raise HTTPException(status_code=401, detail="Authorization header missing.")
    if not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Invalid token format. Must be Bearer token.")
    
    token = authorization.split(" ")[1]
    
    cache_key = f"auth_token:{token}"
    cached_user = redis_conn.get(cache_key)
    if cached_user:
        return json.loads(cached_user)
    
    # Bypass for Locust load testing
    if token.endswith(".mock_signature") and os.getenv("ALLOW_MOCK_TOKENS", "false").lower() == "true":
        try:
            payload_b64 = token.split(".")[1]
            payload_b64 += "=" * ((4 - len(payload_b64) % 4) % 4)
            payload = json.loads(base64.urlsafe_b64decode(payload_b64).decode("utf-8"))
            return {"id": payload.get("sub", "mock-user"), "user_metadata": {}}
        except Exception:
            pass

    if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(status_code=500, detail="Supabase backend configuration is missing.")
        
    headers = {
        "apikey": SUPABASE_SERVICE_ROLE_KEY,
        "Authorization": f"Bearer {token}"
    }
    
    try:
        client = request.app.state.http_client
        response = await client.get(f"{SUPABASE_URL}/auth/v1/user", headers=headers)
        
        if response.status_code != 200:
            raise HTTPException(status_code=401, detail="Session expired or invalid token.")
            
        user_info = response.json()
        # Short cache: a logout, password reset or "must change password" reaches HreFSpeak within a minute.
        redis_conn.setex(cache_key, 60, json.dumps(user_info))
        return user_info
    except HTTPException as he:
        raise he
    except httpx.TransportError as e:
        # Network problem reaching Supabase: temporary, the browser retries automatically.
        print(f"Auth verification network error: {type(e).__name__}: {e!r}")
        raise HTTPException(status_code=503, detail="Could not reach the login server. Retrying - your recording is saved.")
    except Exception as e:
        print(f"Auth verification error: {type(e).__name__}: {e!r}")
        raise HTTPException(status_code=500, detail="Login check failed. Please try again.")

# ---------------------------------------------------------------------------
# Who is calling. On href-school (SUPABASE_DB_SCHEMA=speak) a login is shared by every HreF app: the person is
# found in core.people by their login, their HreFSpeak role in core.app_access (app "speak"). A student's
# history stays on their speak.students row (one per class), so for students the rest of the backend sees that
# row's id as user["id"], exactly as before when the login id was the student id. Teachers keep the login id
# (speak.teachers.id is the login id). Research scorers keep their own logins, outside the school list.
# On the old project (no SUPABASE_DB_SCHEMA) nothing of this runs and the old rules apply.
# ---------------------------------------------------------------------------

SHARED_LOGIN = supa.DB_SCHEMA != "public"
TEACHER_ROLES = ("teacher", "admin")


async def _rest_get(request: Request, path: str, params: dict, headers: Optional[dict] = None) -> list:
    try:
        resp = await request.app.state.http_client.get(
            f"{SUPABASE_URL}/rest/v1/{path}", params=params, headers=headers or _service_headers())
    except httpx.TransportError:
        raise HTTPException(status_code=503, detail="Could not reach the login server. Please try again.")
    if resp.status_code != 200:
        print(f"Lookup {path} failed ({resp.status_code}): {resp.text[:200]}")
        raise HTTPException(status_code=503, detail="Could not check your account. Please try again.")
    return resp.json()


async def _speak_identity(request: Request, auth_id: str) -> dict:
    """{"person": {...} | None, "role": "student" | "teacher" | "admin" | None, "students": [active rows]}"""
    cache_key = f"speak_ident:{auth_id}"
    cached = redis_conn.get(cache_key)
    if cached is not None:
        return json.loads(cached)
    ident = {"person": None, "role": None, "students": []}
    if UUID_RE.match(auth_id or ""):
        people = await _rest_get(request, "people", {
            "auth_user_id": f"eq.{auth_id}", "status": "eq.active",
            "select": "id,login_id,full_name,class_or_unit"}, supa.core_headers(_service_headers()))
        if people:
            person = people[0]
            ident["person"] = person
            access = await _rest_get(request, "app_access", {
                "person_id": f"eq.{person['id']}", "app": f"eq.{supa.APP}", "select": "role"},
                supa.core_headers(_service_headers()))
            ident["role"] = access[0]["role"] if access else None
            ident["students"] = await _rest_get(request, "students", {
                "person_id": f"eq.{person['id']}", "removed_at": "is.null",
                "select": "id,class_id,full_name,school_id", "order": "created_at.desc"})
    redis_conn.setex(cache_key, 60, json.dumps(ident))
    return ident


def _refuse_if_must_change(user_info: dict):
    """A first password (or one a teacher reset) must be changed before anything else, in every HreF app."""
    if (user_info.get("app_metadata") or {}).get("must_change_password") is True:
        raise HTTPException(status_code=403, detail="Change your first password before you continue.")


def _forget_identity(auth_id: Optional[str]):
    if auth_id:
        redis_conn.delete(f"speak_ident:{auth_id}", f"teacher_row:{auth_id}")


async def verify_authenticated(request: Request, authorization: Optional[str] = Header(None)):
    """
    Any HreFSpeak user. On href-school a student's user["id"] becomes their student row id (the class picked in
    the app is sent as X-Speak-Student; without it, the newest class). Logins without HreFSpeak access are refused.
    """
    user_info = await _verify_token(authorization, request)
    if not SHARED_LOGIN:
        return user_info
    if (user_info.get("app_metadata") or {}).get("kind") == "scorer":
        return {**user_info, "speak_role": "scorer"}
    _refuse_if_must_change(user_info)
    auth_id = user_info.get("id")
    ident = await _speak_identity(request, auth_id)
    if ident["role"] in TEACHER_ROLES:
        return {**user_info, "speak_role": "teacher", "person": ident["person"]}
    if ident["students"]:
        wanted = request.headers.get("X-Speak-Student")
        row = next((s for s in ident["students"] if s["id"] == wanted), ident["students"][0])
        return {**user_info, "id": row["id"], "auth_id": auth_id, "speak_role": "student",
                "student": row, "person": ident["person"]}
    raise HTTPException(status_code=403, detail="This login has no HreFSpeak access. Ask your teacher to add you to a class.")


async def _teacher_row(request: Request, user_id: str):
    """The caller's row in teachers (or None), cached for a minute."""
    cache_key = f"teacher_row:{user_id}"
    cached = redis_conn.get(cache_key)
    if cached is not None:
        return json.loads(cached)
    if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(status_code=500, detail="Supabase backend configuration is missing.")
    if not UUID_RE.match(user_id or ""):
        return None
    rows = await _rest_get(request, "teachers", {"id": f"eq.{user_id}", "select": "id,full_name,status,is_admin"})
    row = rows[0] if rows else None
    redis_conn.setex(cache_key, 60, json.dumps(row))
    return row


async def _ensure_teacher_row(request: Request, auth_id: str, ident: dict) -> dict:
    """A teacher's row is made on their first visit (classes and studies belong to it); is_admin follows the role."""
    row = await _teacher_row(request, auth_id)
    is_admin = ident["role"] == "admin"
    if row and row.get("is_admin") == is_admin and row.get("status") == "approved":
        return row
    person = ident["person"] or {}
    payload = {"id": auth_id, "full_name": (row or {}).get("full_name") or person.get("full_name") or "Teacher",
               "status": "approved", "is_admin": is_admin, "person_id": person.get("id")}
    resp = await request.app.state.http_client.post(
        f"{SUPABASE_URL}/rest/v1/teachers", params={"on_conflict": "id"}, json=payload,
        headers={**_service_headers(), "Prefer": "resolution=merge-duplicates,return=representation"})
    if resp.status_code not in (200, 201):
        print(f"Teacher row failed ({resp.status_code}): {resp.text[:200]}")
        raise HTTPException(status_code=503, detail="Could not set up your teacher account. Please try again.")
    redis_conn.delete(f"teacher_row:{auth_id}")
    return resp.json()[0]


async def verify_teacher(request: Request, authorization: Optional[str] = Header(None)):
    """
    Teacher endpoints. href-school: the login has the "teacher" or "admin" role for HreFSpeak in core.app_access.
    Old project: an APPROVED row in public.teachers. (The 'role' in user_metadata is never used for this:
    users can edit their own metadata.)
    """
    user_info = await _verify_token(authorization, request)
    if SHARED_LOGIN:
        _refuse_if_must_change(user_info)
        ident = await _speak_identity(request, user_info.get("id"))
        if ident["role"] not in TEACHER_ROLES:
            raise HTTPException(status_code=403, detail="Access denied. This login has no HreFSpeak teacher access.")
        row = await _ensure_teacher_row(request, user_info.get("id"), ident)
        return {**user_info, "teacher": row, "speak_role": "teacher", "person": ident["person"]}
    row = await _teacher_row(request, user_info.get("id"))
    if not row or row.get("status") != "approved":
        raise HTTPException(status_code=403, detail="Access denied. This account is not an approved teacher.")
    user_info["teacher"] = row
    return user_info


async def verify_admin(request: Request, authorization: Optional[str] = Header(None)):
    teacher = await verify_teacher(request, authorization)
    if not (teacher.get("teacher") or {}).get("is_admin"):
        raise HTTPException(status_code=403, detail="Only HreFSpeak admins can do this.")
    return teacher

# --- Endpoints ---

@app.get("/")
def read_root():
    return {
        "status": "online",
        "message": "Welcome to the English speaking assessment platform API"
    }

@app.get("/health")
def health_check():
    if not os.getenv("GROQ_API_KEY") or not os.getenv("GEMINI_API_KEY") or not SUPABASE_URL:
        raise HTTPException(status_code=503, detail="Missing essential API keys.")
    return {"status": "healthy"}

@app.get("/ai-status")
def ai_status():
    """
    Check the availability of the AI backend based on rate limits and queue length.
    """
    from utils import ai as ai_mod
    waiting = sum(len(q) for q in pipeline.queues.values())
    if ai_mod.limiter.all_cooling(ai_mod.GRADE_MODELS) or ai_mod.limiter.all_cooling(ai_mod.TRANSCRIBE_MODELS):
        return {"status": "busy", "message": f"AI is at its limit - submissions wait in line ({waiting} waiting)."}
    if waiting >= 5:
        return {"status": "busy", "message": f"AI is busy ({waiting} submissions in line). Yours will still be graded."}
    return {"status": "ready", "message": "AI is ready."}

async def _enroll_student(client, student, classId, classCode, headers):
    sanitized_school_id = "".join(c for c in student.schoolId if c.isalnum())
    email = f"student_{sanitized_school_id}@{classCode}.HreFSpeak.com".lower()
    
    # Password defaults to School ID, padded to 6 chars if needed
    password = _starting_password(student.schoolId)

    payload = {
        "email": email,
        "password": password,
        "email_confirm": True,
        "user_metadata": {
            "role": "student",
            "class_id": classId,
            "full_name": student.fullName,
            "school_id": student.schoolId,
            "requires_password_change": True
        }
    }
    
    try:
        response = await client.post(
            f"{SUPABASE_URL}/auth/v1/admin/users",
            headers=headers,
            json=payload
        )
        
        if response.status_code in [200, 201]:
            return {"success": True, "password": password, "student": student}
        err_data = response.json() if response.headers.get("content-type", "").startswith("application/json") else {}
        err_msg = err_data.get("msg") or err_data.get("error_description") or response.text
        if response.status_code == 422 or "already" in str(err_msg).lower():
            # Same School ID in the same class: a student who was removed earlier comes back with their history.
            restored = await _restore_removed_student(client, student, classId, password, headers)
            if restored:
                return {"success": True, "password": password, "student": student, "restored": True}
        return {"success": False, "error": f"{student.fullName} ({student.schoolId}): {err_msg}"}
    except Exception as e:
        return {"success": False, "error": f"{student.fullName} ({student.schoolId}): {str(e)}"}

async def _restore_removed_student(client, student, classId, password, headers) -> bool:
    """Re-opens the account of a removed student of this class: unban, starting password again, history kept."""
    found = await client.get(
        f"{SUPABASE_URL}/rest/v1/students",
        params={"class_id": f"eq.{classId}", "school_id": f"eq.{student.schoolId}",
                "removed_at": "not.is.null", "select": "id"},
        headers=headers,
    )
    rows = found.json() if found.status_code == 200 else []
    if not rows:
        return False
    student_id = rows[0]["id"]
    upd = await client.put(
        f"{SUPABASE_URL}/auth/v1/admin/users/{student_id}",
        headers=headers,
        json={"ban_duration": "none", "password": password, "user_metadata": {"requires_password_change": True}},
    )
    if upd.status_code not in (200, 201):
        return False
    await client.patch(
        f"{SUPABASE_URL}/rest/v1/students",
        params={"id": f"eq.{student_id}"},
        headers=headers,
        json={"removed_at": None, "requires_password_change": True, "full_name": student.fullName},
    )
    return True

async def _class_of_teacher(client, class_id: str, teacher_id: str):
    """The class row if this teacher owns it, else None."""
    resp = await client.get(
        f"{SUPABASE_URL}/rest/v1/classes",
        params={"id": f"eq.{class_id}", "teacher_id": f"eq.{teacher_id}", "select": "id,class_code,class_name"},
        headers=_service_headers(),
    )
    if resp.status_code != 200:
        raise HTTPException(status_code=500, detail="Failed to verify class ownership.")
    rows = resp.json()
    return rows[0] if rows else None

# ---------------------------------------------------------------------------
# Students on the shared login (href-school). A student is enrolled by their NIS: someone already on the school
# list keeps their login and password; someone new gets a login whose first password is their NIS (padded to 6).
# Removing a student never switches off or deletes the login, because other HreF apps use it too.
# ---------------------------------------------------------------------------

async def _auth_user_id_by_email(client, email: str) -> Optional[str]:
    page = 1
    while page <= 50:
        resp = await client.get(f"{SUPABASE_URL}/auth/v1/admin/users", headers=_service_headers(),
                                params={"page": page, "per_page": 1000})
        if resp.status_code != 200:
            return None
        users = (resp.json() or {}).get("users") or []
        for u in users:
            if (u.get("email") or "").lower() == email:
                return u.get("id")
        if len(users) < 1000:
            return None
        page += 1
    return None


async def _ensure_school_login(client, typed_id: str, name: str, class_name: str, kind: str = "student") -> dict:
    """{"person", "created", "password", "error"}: the person on the school list with a login, made if needed."""
    lid = supa.login_id_of(typed_id)
    if not lid:
        return {"error": "no ID"}
    core = supa.core_headers(_service_headers(), write=True)
    resp = await client.get(f"{SUPABASE_URL}/rest/v1/people", headers=core, params={
        "login_id": f"ilike.{lid}", "select": "id,login_id,full_name,status,auth_user_id"})
    if resp.status_code != 200:
        return {"error": "could not read the school list"}
    person = (resp.json() or [None])[0]
    if person and person.get("status") == "left school":
        return {"person": person, "error": "marked as left school"}
    if person and person.get("auth_user_id"):
        return {"person": person, "created": False}
    if not person and not name:
        return {"error": "new to the school list: add the name"}

    full_name = (person or {}).get("full_name") or name
    email = f"{lid}@{supa.LOGIN_DOMAIN}"
    password = supa.starting_password(lid)
    created = False
    made = await client.post(f"{SUPABASE_URL}/auth/v1/admin/users", headers=_service_headers(), json={
        "email": email, "password": password, "email_confirm": True,
        "user_metadata": {"full_name": full_name},
        "app_metadata": {"person_login_id": lid, "kind": kind, "must_change_password": True},
    })
    if made.status_code in (200, 201):
        auth_id = made.json().get("id")
        created = True
    else:
        auth_id = await _auth_user_id_by_email(client, email)
        if not auth_id:
            return {"person": person, "error": f"login not created ({made.status_code})"}

    if person:
        upd = await client.patch(f"{SUPABASE_URL}/rest/v1/people", headers={**core, "Prefer": "return=representation"},
                                 params={"id": f"eq.{person['id']}"}, json={"auth_user_id": auth_id})
    else:
        upd = await client.post(f"{SUPABASE_URL}/rest/v1/people", headers={**core, "Prefer": "return=representation"},
                                json={"login_id": lid, "id_as_written": typed_id.strip(), "kind": kind,
                                      "full_name": full_name, "class_or_unit": class_name or "",
                                      "auth_user_id": auth_id})
    if upd.status_code not in (200, 201) or not upd.json():
        return {"person": person, "error": "could not save the school list entry"}
    return {"person": upd.json()[0], "created": created, "password": password if created else None}


async def _set_speak_access(client, person_id: str, role: Optional[str], only_if_role: Optional[str] = None):
    """core.app_access for HreFSpeak. A student role never replaces a teacher or admin role."""
    core = supa.core_headers(_service_headers(), write=True)
    if role is None:
        params = {"person_id": f"eq.{person_id}", "app": f"eq.{supa.APP}"}
        if only_if_role:
            params["role"] = f"eq.{only_if_role}"
        await client.delete(f"{SUPABASE_URL}/rest/v1/app_access", headers=core, params=params)
        return
    prefer = "resolution=ignore-duplicates" if role == "student" else "resolution=merge-duplicates"
    await client.post(f"{SUPABASE_URL}/rest/v1/app_access", headers={**core, "Prefer": prefer},
                      params={"on_conflict": "person_id,app"},
                      json={"person_id": person_id, "app": supa.APP, "role": role})


async def _drop_student_access_if_unused(client, person_ids):
    """Takes the student role away from people who are no longer in any HreFSpeak class."""
    for pid in {p for p in person_ids if p}:
        resp = await client.get(f"{SUPABASE_URL}/rest/v1/students", headers=_service_headers(), params={
            "person_id": f"eq.{pid}", "removed_at": "is.null", "select": "id", "limit": 1})
        if resp.status_code == 200 and not resp.json():
            await _set_speak_access(client, pid, None, only_if_role="student")


async def _shared_enroll_one(client, student, class_row) -> dict:
    who = f"{student.fullName} ({student.schoolId})"
    login = await _ensure_school_login(client, student.schoolId, student.fullName.strip(), class_row.get("class_name") or "")
    if login.get("error"):
        return {"success": False, "error": f"{who}: {login['error']}"}
    person = login["person"]
    found = await client.get(f"{SUPABASE_URL}/rest/v1/students", headers=_service_headers(), params={
        "class_id": f"eq.{class_row['id']}", "person_id": f"eq.{person['id']}", "select": "id,removed_at"})
    rows = found.json() if found.status_code == 200 else []
    if rows and rows[0].get("removed_at") is None:
        return {"success": False, "error": f"{who}: already in this class"}
    if rows:
        resp = await client.patch(f"{SUPABASE_URL}/rest/v1/students", headers=_service_headers(),
                                  params={"id": f"eq.{rows[0]['id']}"},
                                  json={"removed_at": None, "full_name": student.fullName.strip()})
    else:
        resp = await client.post(f"{SUPABASE_URL}/rest/v1/students", headers=_service_headers(), json={
            "id": str(uuid.uuid4()), "full_name": student.fullName.strip(), "school_id": student.schoolId.strip(),
            "class_id": class_row["id"], "person_id": person["id"], "requires_password_change": False})
    if resp.status_code not in (200, 201, 204):
        return {"success": False, "error": f"{who}: could not add to the class ({resp.status_code})"}
    await _set_speak_access(client, person["id"], "student")
    _forget_identity(person.get("auth_user_id"))
    return {"success": True, "student": student, "password": login.get("password"),
            "restored": bool(rows), "existingLogin": not login.get("created")}


async def _student_in_teachers_class(client, student_id: str, class_id: str, teacher_id: str) -> dict:
    resp = await client.get(f"{SUPABASE_URL}/rest/v1/students", headers=_service_headers(), params={
        "id": f"eq.{student_id}", "class_id": f"eq.{class_id}",
        "select": "id,person_id,school_id,class:classes!inner(teacher_id)"})
    if resp.status_code != 200:
        raise HTTPException(status_code=500, detail="Failed to verify student ownership.")
    rows = resp.json()
    if not rows:
        raise HTTPException(status_code=404, detail="Student not found in this class.")
    if (rows[0].get("class") or {}).get("teacher_id") != teacher_id:
        raise HTTPException(status_code=403, detail="You do not own this class.")
    return rows[0]


async def _person_auth_id(client, person_id: Optional[str]) -> Optional[dict]:
    if not person_id:
        return None
    resp = await client.get(f"{SUPABASE_URL}/rest/v1/people", headers=supa.core_headers(_service_headers()),
                            params={"id": f"eq.{person_id}", "select": "id,login_id,auth_user_id"})
    rows = resp.json() if resp.status_code == 200 else []
    return rows[0] if rows else None


@app.post("/teacher/bulk-enroll")
@limiter.limit("5/minute")
async def bulk_enroll(request: Request, bulk_request: BulkEnrollRequest, teacher: dict = Depends(verify_teacher)):
    if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(status_code=500, detail="Supabase environment configuration missing.")
        
    headers = {
        "apikey": SUPABASE_SERVICE_ROLE_KEY,
        "Authorization": f"Bearer {SUPABASE_SERVICE_ROLE_KEY}",
        "Content-Type": "application/json"
    }
    
    success_count = 0
    failures = []
    successes = []

    client = request.app.state.http_client
    # Only into a class this teacher owns; the class code (part of the login email) comes from the database.
    _require_uuid(bulk_request.classId, "class")
    cls = await _class_of_teacher(client, bulk_request.classId, teacher.get("id"))
    if not cls:
        raise HTTPException(status_code=403, detail="You do not own this class.")
    class_code = cls["class_code"]

    semaphore = asyncio.Semaphore(10)

    async def limited_enroll(client, student):
        async with semaphore:
            if SHARED_LOGIN:
                return await _shared_enroll_one(client, student, cls)
            return await _enroll_student(client, student, bulk_request.classId, class_code, headers)

    results = await asyncio.gather(*[limited_enroll(client, s) for s in bulk_request.students])
        
    for res in results:
        if res["success"]:
            success_count += 1
            successes.append({
                "name": res["student"].fullName,
                "schoolId": res["student"].schoolId,
                "password": res["password"],
                "existingLogin": bool(res.get("existingLogin")),
            })
        else:
            failures.append(res["error"])
            
    return {
        "successCount": success_count,
        "failures": failures,
        "successes": successes
    }

@app.post("/teacher/unenroll-student")
@limiter.limit("10/minute")
async def unenroll_student(request: Request, body: UnenrollRequest, teacher: dict = Depends(verify_teacher)):
    """
    Removes a student from a class WITHOUT deleting anything: their login is switched off (banned) and the
    students row is marked removed_at, so they disappear from the class lists while their results,
    recordings and research data stay. Enrolling the same School ID in the same class again re-opens it.
    """
    if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(status_code=500, detail="Supabase environment configuration missing.")

    headers = {
        "apikey": SUPABASE_SERVICE_ROLE_KEY,
        "Authorization": f"Bearer {SUPABASE_SERVICE_ROLE_KEY}",
        "Content-Type": "application/json"
    }

    # Verify the teacher owns this class
    teacher_id = teacher.get("id")
    client = request.app.state.http_client
    _require_uuid(body.studentId, "student")
    _require_uuid(body.classId, "class")
    if SHARED_LOGIN:
        # The login stays on: other HreF apps use it. Only this class's row is marked removed.
        row = await _student_in_teachers_class(client, body.studentId, body.classId, teacher_id)
        mark = await client.patch(f"{SUPABASE_URL}/rest/v1/students", params={"id": f"eq.{body.studentId}"},
                                  headers=headers, json={"removed_at": datetime.now(timezone.utc).isoformat()})
        if mark.status_code not in (200, 204):
            raise HTTPException(status_code=500, detail="Could not remove the student. Try again.")
        await _drop_student_access_if_unused(client, [row.get("person_id")])
        person = await _person_auth_id(client, row.get("person_id"))
        _forget_identity((person or {}).get("auth_user_id"))
        return {"success": True, "message": "Student removed from the class. Their results are kept."}
    # Check the student belongs to a class owned by this teacher
    verify_resp = await client.get(
        f"{SUPABASE_URL}/rest/v1/students?id=eq.{body.studentId}&class_id=eq.{body.classId}&select=id,class:classes!inner(teacher_id)",
        headers={**headers, "apikey": SUPABASE_SERVICE_ROLE_KEY, "Authorization": f"Bearer {SUPABASE_SERVICE_ROLE_KEY}"}
    )

    if verify_resp.status_code != 200:
        raise HTTPException(status_code=500, detail="Failed to verify student ownership.")

    rows = verify_resp.json()
    if not rows or len(rows) == 0:
        raise HTTPException(status_code=404, detail="Student not found in this class.")

    student_class = rows[0].get("class", {})
    if student_class.get("teacher_id") != teacher_id:
        raise HTTPException(status_code=403, detail="You do not own this class.")

    # Switch the login off (about 100 years) instead of deleting the account and, with it, all results.
    ban_resp = await client.put(
        f"{SUPABASE_URL}/auth/v1/admin/users/{body.studentId}",
        headers=headers,
        json={"ban_duration": "876000h"}
    )
    if ban_resp.status_code not in [200, 201]:
        err_data = ban_resp.json() if ban_resp.headers.get("content-type", "").startswith("application/json") else {}
        err_msg = err_data.get("msg") or err_data.get("error_description") or ban_resp.text
        raise HTTPException(status_code=500, detail=f"Failed to switch off the student's login: {err_msg}")

    mark_resp = await client.patch(
        f"{SUPABASE_URL}/rest/v1/students",
        params={"id": f"eq.{body.studentId}"},
        headers=headers,
        json={"removed_at": datetime.now(timezone.utc).isoformat()}
    )
    if mark_resp.status_code not in [200, 204]:
        raise HTTPException(status_code=500, detail="The login is switched off, but the student could not be hidden from the class list. Try again.")

    return {"success": True, "message": "Student removed from the class. Their results are kept."}

@app.post("/teacher/delete-class")
@limiter.limit("5/minute")
async def delete_class(request: Request, body: DeleteClassRequest, teacher: dict = Depends(verify_teacher)):
    """
    Deletes a class and its students' accounts, but ONLY when nobody in it has results (practice attempts,
    activity or research attempts). A class with results is refused: remove students one by one instead,
    which keeps their data. (The database also refuses, since its foreign keys to students are RESTRICT.)
    """
    if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(status_code=500, detail="Supabase environment configuration missing.")

    headers = {
        "apikey": SUPABASE_SERVICE_ROLE_KEY,
        "Authorization": f"Bearer {SUPABASE_SERVICE_ROLE_KEY}",
        "Content-Type": "application/json"
    }

    teacher_id = teacher.get("id")

    client = request.app.state.http_client
    _require_uuid(body.classId, "class")
    # 1. Verify the teacher owns this class
    verify_resp = await client.get(
        f"{SUPABASE_URL}/rest/v1/classes?id=eq.{body.classId}&teacher_id=eq.{teacher_id}&select=id",
        headers=headers
    )

    if verify_resp.status_code != 200:
        raise HTTPException(status_code=500, detail="Failed to verify class ownership.")

    rows = verify_resp.json()
    if not rows or len(rows) == 0:
        raise HTTPException(status_code=403, detail="You do not own this class.")

    # 1b. Refuse when anything would be lost.
    checks = [
        ("practice results", "assessments", {"select": "student_id,students!inner(class_id)", "students.class_id": f"eq.{body.classId}", "limit": "1"}),
        ("activity logs", "activity_logs", {"select": "student_id,students!inner(class_id)", "students.class_id": f"eq.{body.classId}", "limit": "1"}),
        ("research test attempts", "research_attempts", {"select": "id", "class_id": f"eq.{body.classId}", "limit": "1"}),
    ]
    for label, table, params in checks:
        r = await client.get(f"{SUPABASE_URL}/rest/v1/{table}", params=params, headers=headers)
        if r.status_code != 200:
            raise HTTPException(status_code=500, detail=f"Could not check the class for {label}; nothing was deleted.")
        if r.json():
            raise HTTPException(
                status_code=409,
                detail=f"This class has {label}, so it cannot be deleted. Remove students one by one instead: their results are kept.",
            )

    # 2. Fetch all student IDs in the class
    students_resp = await client.get(
        f"{SUPABASE_URL}/rest/v1/students?class_id=eq.{body.classId}&select=" + ("id,person_id" if SHARED_LOGIN else "id"),
        headers=headers
    )

    if students_resp.status_code != 200:
        raise HTTPException(status_code=500, detail="Failed to fetch students for class.")

    student_rows = students_resp.json()
    student_ids = [s["id"] for s in student_rows]

    # 3. Delete the class record (cascade handles students, assessments, activity_logs)
    del_resp = await client.delete(
        f"{SUPABASE_URL}/rest/v1/classes?id=eq.{body.classId}",
        headers=headers
    )

    if del_resp.status_code not in [200, 204]:
        err_data = del_resp.json() if del_resp.headers.get("content-type", "").startswith("application/json") else {}
        err_msg = err_data.get("msg") or err_data.get("message") or err_data.get("error_description") or del_resp.text
        if "foreign key" in str(err_msg).lower() or err_data.get("code") == "23503":
            raise HTTPException(status_code=409, detail="This class still has results, so it cannot be deleted. Nothing was deleted.")
        raise HTTPException(status_code=500, detail=f"Failed to delete class: {err_msg}")

    if SHARED_LOGIN:
        # Logins are shared by every HreF app: they are never deleted here, only the HreFSpeak role goes.
        await _drop_student_access_if_unused(client, [s.get("person_id") for s in student_rows])
        return {"success": True, "deletedStudents": len(student_rows)}

    # 4. Delete each student's auth account concurrently (best effort cleanup)
    deleted_count = 0
    semaphore = asyncio.Semaphore(10)

    async def delete_auth_user(student_id: str):
        async with semaphore:
            resp = await client.delete(
                f"{SUPABASE_URL}/auth/v1/admin/users/{student_id}",
                headers=headers
            )
            return resp.status_code in [200, 204]

    results = await asyncio.gather(*[delete_auth_user(sid) for sid in student_ids])
    deleted_count = sum(1 for r in results if r)

    return {"success": True, "deletedStudents": deleted_count}

@app.post("/teacher/reset-student-password")
@limiter.limit("10/minute")
async def reset_student_password(request: Request, body: ResetPasswordRequest, teacher: dict = Depends(verify_teacher)):
    """
    Resets a student's password to their school ID (padded to 6 chars)
    and flags the account as requiring a password change.
    """
    if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(status_code=500, detail="Supabase environment configuration missing.")

    headers = {
        "apikey": SUPABASE_SERVICE_ROLE_KEY,
        "Authorization": f"Bearer {SUPABASE_SERVICE_ROLE_KEY}",
        "Content-Type": "application/json"
    }

    teacher_id = teacher.get("id")

    client = request.app.state.http_client
    _require_uuid(body.studentId, "student")
    _require_uuid(body.classId, "class")
    if SHARED_LOGIN:
        # The shared HreF password: it changes in every HreF app, and must be changed again at the next login.
        row = await _student_in_teachers_class(client, body.studentId, body.classId, teacher_id)
        person = await _person_auth_id(client, row.get("person_id"))
        if not person or not person.get("auth_user_id"):
            raise HTTPException(status_code=404, detail="This student has no HreF login yet.")
        new_password = supa.starting_password(person["login_id"])
        upd = await client.put(f"{SUPABASE_URL}/auth/v1/admin/users/{person['auth_user_id']}", headers=headers,
                               json={"password": new_password, "app_metadata": {"must_change_password": True}})
        if upd.status_code not in (200, 201):
            raise HTTPException(status_code=500, detail="Failed to reset the password. Try again.")
        return {"success": True, "message": "Password reset to their ID. It is their HreF password in every app.",
                "password": new_password}
    # 1. Verify the teacher owns this class (same pattern as unenroll-student)
    verify_resp = await client.get(
        f"{SUPABASE_URL}/rest/v1/students?id=eq.{body.studentId}&class_id=eq.{body.classId}&select=id,class:classes!inner(teacher_id)",
        headers=headers
    )

    if verify_resp.status_code != 200:
        raise HTTPException(status_code=500, detail="Failed to verify student ownership.")

    rows = verify_resp.json()
    if not rows or len(rows) == 0:
        raise HTTPException(status_code=404, detail="Student not found in this class.")

    student_class = rows[0].get("class", {})
    if student_class.get("teacher_id") != teacher_id:
        raise HTTPException(status_code=403, detail="You do not own this class.")

    # 2. Calculate password: schoolId padded to 6 chars if shorter
    new_password = _starting_password(body.schoolId)

    # 3. Update the auth user's password and flag for password change
    update_resp = await client.put(
        f"{SUPABASE_URL}/auth/v1/admin/users/{body.studentId}",
        headers=headers,
        json={
            "password": new_password,
            "user_metadata": {
                "requires_password_change": True
            }
        }
    )

    if update_resp.status_code not in [200, 201]:
        err_data = update_resp.json() if update_resp.headers.get("content-type", "").startswith("application/json") else {}
        err_msg = err_data.get("msg") or err_data.get("error_description") or update_resp.text
        raise HTTPException(status_code=500, detail=f"Failed to reset password: {err_msg}")

    # 4. Also update the public.students table so the UI reflects the 'New' status
    await client.patch(
        f"{SUPABASE_URL}/rest/v1/students?id=eq.{body.studentId}",
        headers=headers,
        json={
            "requires_password_change": True
        }
    )

    return {"success": True, "message": "Password reset successfully."}

# ---------------------------------------------------------------------------
# The signed-in person (href-school only): what the app shows after login, the first-password change, and
# the admin page's list of teachers.
# ---------------------------------------------------------------------------

class PasswordChange(BaseModel):
    password: str


class TeacherAccess(BaseModel):
    id: str                       # NIK as typed
    role: Optional[str] = None    # "teacher", "admin", or None to take HreFSpeak teacher access away
    name: Optional[str] = None    # only needed for someone new to the school list


def _require_shared_login():
    if not SHARED_LOGIN:
        raise HTTPException(status_code=404, detail="Not available on this server.")


@app.get("/me")
@limiter.limit("60/minute")
async def me(request: Request, authorization: Optional[str] = Header(None)):
    _require_shared_login()
    user_info = await _verify_token(authorization, request)
    meta = user_info.get("user_metadata") or {}
    must_change = (user_info.get("app_metadata") or {}).get("must_change_password") is True
    if (user_info.get("app_metadata") or {}).get("kind") == "scorer":
        return {"role": "scorer", "name": meta.get("full_name"), "mustChangePassword": False, "students": []}
    ident = await _speak_identity(request, user_info.get("id"))
    role = None
    if ident["role"] in TEACHER_ROLES:
        await _ensure_teacher_row(request, user_info.get("id"), ident)
        role = ident["role"]
    elif ident["students"]:
        role = "student"
    person = ident["person"] or {}
    return {"role": role, "name": person.get("full_name"), "loginId": person.get("login_id"),
            "mustChangePassword": must_change, "students": ident["students"]}


@app.post("/me/password")
@limiter.limit("5/minute")
async def change_my_password(request: Request, body: PasswordChange, authorization: Optional[str] = Header(None)):
    """Sets a new shared HreF password (every app) and clears the 'change your first password' mark."""
    _require_shared_login()
    user_info = await _verify_token(authorization, request)
    password = body.password or ""
    # The same rule as the Portal and HreFTrack: the password is shared by every HreF app.
    if len(password) < 8:
        raise HTTPException(status_code=400, detail="Use at least 8 characters.")
    if not (re.search(r"[A-Z]", password) and re.search(r"[a-z]", password) and re.search(r"[0-9]", password)):
        raise HTTPException(status_code=400, detail="Use upper case, lower case and at least one number.")
    auth_id = _require_uuid(user_info.get('id'), 'login')
    client = request.app.state.http_client
    resp = await client.put(
        f"{SUPABASE_URL}/auth/v1/admin/users/{auth_id}",
        headers=_service_headers(), json={"password": password, "app_metadata": {"must_change_password": False}})
    if resp.status_code not in (200, 201):
        raise HTTPException(status_code=500, detail="Could not change the password. Please try again.")
    # HreFTrack keeps its own copy of the flag; clear it too, as the Portal does (no row: nothing happens).
    try:
        await client.patch(f"{SUPABASE_URL}/rest/v1/profiles", params={"id": f"eq.{auth_id}"},
                           headers={**_service_headers(), "Accept-Profile": "track", "Content-Profile": "track"},
                           json={"needs_password_change": False})
    except httpx.TransportError:
        pass
    redis_conn.delete(f"auth_token:{(authorization or '').split(' ')[-1]}")
    return {"success": True}


@app.get("/admin/teachers")
@limiter.limit("30/minute")
async def list_teachers(request: Request, admin: dict = Depends(verify_admin)):
    _require_shared_login()
    access = await _rest_get(request, "app_access", {
        "app": f"eq.{supa.APP}", "role": "in.(teacher,admin)",
        "select": "role,person:people(id,login_id,full_name,class_or_unit,auth_user_id)"},
        supa.core_headers(_service_headers()))
    ids = [a["person"]["auth_user_id"] for a in access if (a.get("person") or {}).get("auth_user_id")]
    classes = await _rest_get(request, "classes", {"teacher_id": f"in.({','.join(ids)})", "select": "teacher_id"}) if ids else []
    counts = {}
    for c in classes:
        counts[c["teacher_id"]] = counts.get(c["teacher_id"], 0) + 1
    rows = [{"loginId": a["person"]["login_id"], "name": a["person"]["full_name"], "unit": a["person"]["class_or_unit"],
             "role": a["role"], "classes": counts.get(a["person"].get("auth_user_id"), 0),
             "isMe": a["person"].get("auth_user_id") == admin.get("id")} for a in access if a.get("person")]
    rows.sort(key=lambda r: (r["role"] != "admin", (r["name"] or "").lower()))
    return {"teachers": rows}


@app.post("/admin/teachers")
@limiter.limit("20/minute")
async def set_teacher(request: Request, body: TeacherAccess, admin: dict = Depends(verify_admin)):
    """Gives a staff member HreFSpeak teacher or admin access by their NIK, or takes it away."""
    _require_shared_login()
    if body.role not in (None, "teacher", "admin"):
        raise HTTPException(status_code=400, detail="Role must be teacher or admin.")
    client = request.app.state.http_client
    if body.role is None:
        lid = supa.login_id_of(body.id)
        people = await _rest_get(request, "people", {"login_id": f"ilike.{lid}", "select": "id,auth_user_id"},
                                 supa.core_headers(_service_headers()))
        if not people:
            raise HTTPException(status_code=404, detail="Nobody with this ID is on the school list.")
        if people[0].get("auth_user_id") == admin.get("id"):
            raise HTTPException(status_code=400, detail="You cannot take away your own admin access.")
        await _set_speak_access(client, people[0]["id"], None, only_if_role=None)
        _forget_identity(people[0].get("auth_user_id"))
        return {"success": True}
    login = await _ensure_school_login(client, body.id, (body.name or "").strip(), "", kind="staff")
    if login.get("error"):
        raise HTTPException(status_code=400, detail=f"{body.id}: {login['error']}")
    person = login["person"]
    if person.get("auth_user_id") == admin.get("id") and body.role != "admin":
        raise HTTPException(status_code=400, detail="You cannot take away your own admin access.")
    await _set_speak_access(client, person["id"], body.role)
    _forget_identity(person.get("auth_user_id"))
    return {"success": True, "password": login.get("password"), "name": person.get("full_name")}


@app.post("/transcribe")
@limiter.limit("10/minute")
async def transcribe(request: Request, file: UploadFile = File(...), user: dict = Depends(verify_authenticated)):
    """
    Transcribes an uploaded audio file (typically webm or mp4) using Groq Whisper.
    """
    try:
        MAX_FILE_SIZE = 10 * 1024 * 1024  # 10MB
        content = await file.read()
        if len(content) > MAX_FILE_SIZE:
            raise HTTPException(status_code=413, detail="File too large. Maximum 10MB.")
        if len(content) < 2000:
            raise ValueError("Audio recording is too short or empty. Please speak clearly for at least 2 seconds.")
        filename = file.filename or "recording.webm"
        
        # Write to temp file to avoid passing large bytes through Redis
        suffix = os.path.splitext(filename)[1] or ".webm"
        with tempfile.NamedTemporaryFile(delete=False, suffix=suffix, dir=pipeline.AUDIO_DIR) as tmp:
            tmp.write(content)
            temp_path = tmp.name
        
        # Enqueue the job with file path instead of raw bytes
        job = await asyncio.to_thread(
            transcribe_queue.enqueue,
            "utils.ai.transcribe_audio_from_file", 
            temp_path, 
            filename, 
            result_ttl=3600, job_timeout=3600
        )
        return {"job_id": job.get_id()}
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except HTTPException as he:
        raise he
    except Exception as e:
        print(f"Transcription error: {e}")
        raise HTTPException(status_code=500, detail="Transcription failed. Please try again later.")

@app.post("/grade")
@limiter.limit("10/minute")
async def grade(request: Request, grade_data: GradeRequest, user: dict = Depends(verify_authenticated)):
    """
    Evaluates the student's transcript or dialogue using Gemini 2.5 Flash.
    Returns schema-specific JSON based on the selected mode.
    """
    try:
        retry_policy = None  # jobs wait for AI capacity themselves now
        if grade_data.mode == "read_aloud":
            if not grade_data.source_text or not grade_data.transcript:
                raise HTTPException(status_code=400, detail="read_aloud requires 'source_text' and 'transcript'")
            job = await asyncio.to_thread(grade_queue.enqueue, "utils.ai.evaluate_read_aloud", grade_data.source_text, grade_data.transcript, result_ttl=3600, job_timeout=3600, retry=retry_policy)
            
        elif grade_data.mode == "qa":
            if not grade_data.question or not grade_data.transcript:
                raise HTTPException(status_code=400, detail="qa requires 'question' and 'transcript'")
            job = await asyncio.to_thread(grade_queue.enqueue, "utils.ai.evaluate_qa", [{"question": grade_data.question, "transcript": grade_data.transcript}], result_ttl=3600, job_timeout=3600, retry=retry_policy)
            
        elif grade_data.mode == "conversation":
            if not grade_data.messages or len(grade_data.messages) == 0:
                raise HTTPException(status_code=400, detail="conversation requires 'messages'")
            job = await asyncio.to_thread(grade_queue.enqueue, "utils.ai.evaluate_conversation", grade_data.messages, result_ttl=3600, job_timeout=3600, retry=retry_policy)
            
        elif grade_data.mode == "debate":
            if not grade_data.motion or not grade_data.role or not grade_data.transcript:
                raise HTTPException(status_code=400, detail="debate requires 'motion', 'role', and 'transcript'")
            job = await asyncio.to_thread(grade_queue.enqueue, "utils.ai.evaluate_debate", grade_data.motion, grade_data.role, grade_data.transcript, result_ttl=3600, job_timeout=3600, retry=retry_policy)
            
        else:
            raise HTTPException(status_code=400, detail=f"Invalid mode: {grade_data.mode}")
            
        return {"job_id": job.get_id()}
            
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except HTTPException as he:
        raise he
    except Exception as e:
        print(f"Grading error: {e}")
        raise HTTPException(status_code=500, detail="Grading failed. Please try again later.")

@app.post("/chat_reply")
@limiter.limit("15/minute")
async def chat_reply(request: Request, chat_data: ChatReplyRequest, user: dict = Depends(verify_authenticated)):
    """
    Generates a brief response to continue the conversation, using Groq Qwen 3.6-27B.
    """
    try:
        reply = await asyncio.to_thread(get_chat_reply, chat_data.messages)
        return {"reply": reply}
    except (AIBusyError, AITransientError):
        # The frontend retries automatically on this status.
        raise HTTPException(status_code=503, detail="AI_BUSY: The tutor is busy, retrying...")
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except HTTPException as he:
        raise he
    except Exception as e:
        print(f"Chat reply error: {e}")
        raise HTTPException(status_code=500, detail="Chat generation failed. Please try again later.")


@app.post("/mattering/opposition")
@limiter.limit("15/minute")
async def mattering_opposition(request: Request, body: MatteringOppositionRequest,
                               user: dict = Depends(verify_authenticated)):
    """Mattering drill, round 2: an opposing argument for the student to rebut."""
    if not body.motion.strip() or not body.role.strip() or not body.argument.strip():
        raise HTTPException(status_code=400, detail="motion, role and argument are required")
    try:
        text = await asyncio.to_thread(get_mattering_opposition, body.motion, body.role, body.argument)
        return {"opposition": text}
    except (AIBusyError, AITransientError):
        # The frontend retries automatically on this status.
        raise HTTPException(status_code=503, detail="AI_BUSY: The sparring partner is busy, retrying...")
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as e:
        print(f"Mattering opposition error: {e}")
        raise HTTPException(status_code=500, detail="Could not prepare the opposing argument. Please try again.")


# ---------------------------------------------------------------------------
# Submission API (v2): one call per submission, results kept for 48h,
# resumable after refresh, retry without re-recording.
# ---------------------------------------------------------------------------

MAX_AUDIO_BYTES = 24 * 1024 * 1024  # Groq's free Whisper accepts files up to 25MB (long debate speeches)
ALLOWED_AUDIO_EXT = {".webm", ".mp4", ".m4a", ".ogg", ".wav", ".mp3", ".mpeg", ".mpga", ".flac"}


def _user_id(user: dict) -> str:
    return str(user.get("id") or "anonymous")


def _idempotent_lookup(user_id: str, client_id: Optional[str]):
    if not client_id:
        return None
    existing = redis_conn.get(f"idem:{user_id}:{client_id}")
    if existing:
        sub = pipeline.load(existing.decode() if isinstance(existing, bytes) else existing)
        if sub:
            return sub
    return None


def _remember_idempotency(user_id: str, client_id: Optional[str], sub_id: str):
    if client_id:
        redis_conn.setex(f"idem:{user_id}:{client_id}", pipeline.SUB_TTL, sub_id)


def _validate_params(mode: str, params: dict):
    if mode == "read_aloud" and not params.get("source_text"):
        raise HTTPException(status_code=400, detail="read_aloud requires 'source_text'")
    if mode == "qa" and not (params.get("question") or params.get("answers")):
        raise HTTPException(status_code=400, detail="qa requires 'question' or 'answers'")
    if mode == "debate" and not (params.get("motion") and params.get("role")):
        raise HTTPException(status_code=400, detail="debate requires 'motion' and 'role'")
    if mode == "mattering" and not (params.get("motion") and params.get("role")):
        raise HTTPException(status_code=400, detail="mattering requires 'motion' and 'role'")
    if mode == "conversation" and not params.get("messages"):
        raise HTTPException(status_code=400, detail="conversation requires 'messages'")


@app.post("/submit")
@limiter.limit("20/minute")
async def submit_audio(
    request: Request,
    file: UploadFile = File(...),
    mode: str = Form(...),
    client_id: Optional[str] = Form(None),
    duration: Optional[float] = Form(None),
    source_text: Optional[str] = Form(None),
    question: Optional[str] = Form(None),
    motion: Optional[str] = Form(None),
    role: Optional[str] = Form(None),
    material_title: Optional[str] = Form(None),
    session_seconds: Optional[float] = Form(None),
    auto_save: Optional[bool] = Form(True),
    keep_as: Optional[str] = Form(None),   # "transcribe" turns only: keep the recording for review
    user: dict = Depends(verify_authenticated),
):
    """Upload a recording once. It is transcribed and (unless mode='transcribe') graded."""
    if mode not in pipeline.AUDIO_MODES:
        raise HTTPException(status_code=400, detail=f"Invalid mode: {mode}")
    user_id = _user_id(user)

    existing = await asyncio.to_thread(_idempotent_lookup, user_id, client_id)
    if existing:  # same upload retried after a network hiccup
        return pipeline.public_view(existing)

    params = {"source_text": source_text, "question": question, "motion": motion, "role": role,
              "material_title": material_title}
    params = {k: v for k, v in params.items() if v}
    _validate_params(mode, params)

    if mode in storage.MODE_SLOTS:
        audio_slot = mode
    elif mode == "transcribe" and keep_as in storage.TURN_SLOTS:
        audio_slot = keep_as
    else:
        audio_slot = None

    content = await file.read()
    if len(content) > MAX_AUDIO_BYTES:
        raise HTTPException(status_code=413, detail="Recording is too large (max 24MB). Please record a shorter answer.")
    if len(content) < 2000:
        raise HTTPException(status_code=400, detail="Recording is too short or empty. Please speak for at least 2 seconds.")

    filename = file.filename or "recording.webm"
    ext = os.path.splitext(filename)[1].lower()
    if ext not in ALLOWED_AUDIO_EXT:
        ext = ".webm"
    path = os.path.join(pipeline.AUDIO_DIR, f"{secrets.token_hex(12)}{ext}")
    with open(path, "wb") as f:
        f.write(content)

    def create():
        sub = pipeline.new_submission(user_id, mode, params, audio_path=path,
                                      filename=f"recording{ext}", duration=duration,
                                      audio_slot=audio_slot,
                                      auto_save=bool(auto_save) and mode != "transcribe",
                                      session_seconds=session_seconds)
        _remember_idempotency(user_id, client_id, sub["id"])
        return pipeline.public_view(pipeline.enqueue_stage(sub))

    return await asyncio.to_thread(create)


class TextSubmitRequest(BaseModel):
    mode: str
    client_id: Optional[str] = None
    transcript: Optional[str] = None
    source_text: Optional[str] = None
    question: Optional[str] = None
    messages: Optional[List[dict]] = None
    motion: Optional[str] = None
    role: Optional[str] = None
    material_title: Optional[str] = None
    notes: Optional[str] = None            # mattering: the student's written issue breakdown
    opposition: Optional[str] = None       # mattering: the opposing argument they had to answer
    rebuttal: Optional[str] = None         # mattering: transcript of their rebuttal
    audio_subs: Optional[Dict[str, str]] = None  # mattering / qa: {slot: id of the turn that recorded it}
    answers: Optional[List[dict]] = None   # qa: [{question, transcript, duration_s, speak_seconds, repeats, max_repeats,
    #                                              think_seconds, prep_seconds, question_shown, left_app, left_seconds, copy_attempts}]
    session_seconds: Optional[float] = None
    auto_save: bool = True


def _clean_qa_answers(answers):
    """Q&A session answers as sent by the browser -> a small, safe list."""
    def num(v, low, high, default=None):
        try:
            return max(low, min(high, float(v)))
        except (TypeError, ValueError):
            return default
    out = []
    for a in (answers or [])[:ai.QA_MAX_QUESTIONS]:
        if not isinstance(a, dict) or not str(a.get("question") or "").strip():
            continue
        item = {"question": str(a["question"]).strip()[:600],
                "transcript": str(a.get("transcript") or "").strip()[:6000]}
        for key, low, high in (("duration_s", 0, 900), ("speak_seconds", 0, 900), ("repeats", 0, 5), ("max_repeats", 0, 5),
                               ("think_seconds", 0, 900), ("prep_seconds", 0, 3600), ("left_app", 0, 99),
                               ("left_seconds", 0, 3600), ("copy_attempts", 0, 99)):
            v = num(a.get(key), low, high)
            if v is not None:
                item[key] = round(v, 1) if key in ("duration_s", "prep_seconds") else int(v)
        if isinstance(a.get("question_shown"), bool):
            item["question_shown"] = a["question_shown"]
        out.append(item)
    return out


@app.post("/submit-text")
@limiter.limit("20/minute")
async def submit_text(request: Request, body: TextSubmitRequest, user: dict = Depends(verify_authenticated)):
    """Grade something that is already text (conversation history, or a saved transcript)."""
    if body.mode not in pipeline.GRADED_MODES:
        raise HTTPException(status_code=400, detail=f"Invalid mode: {body.mode}")
    if body.mode != "conversation" and not (body.transcript or "").strip():
        raise HTTPException(status_code=400, detail="transcript is required")
    user_id = _user_id(user)
    existing = await asyncio.to_thread(_idempotent_lookup, user_id, body.client_id)
    if existing:
        return pipeline.public_view(existing)
    params = {k: v for k, v in {
        "source_text": body.source_text, "question": body.question, "messages": body.messages,
        "motion": body.motion, "role": body.role, "material_title": body.material_title,
        "notes": (body.notes or "")[:4000], "opposition": (body.opposition or "")[:3000],
        "rebuttal": (body.rebuttal or "")[:8000],
        "audio_subs": {k: str(v)[:64] for k, v in (body.audio_subs or {}).items() if k in storage.TURN_SLOTS},
        "answers": _clean_qa_answers(body.answers) if body.mode == "qa" else None,
    }.items() if v}
    _validate_params(body.mode, params)

    def create():
        sub = pipeline.new_submission(user_id, body.mode, params, transcript=body.transcript,
                                      auto_save=body.auto_save, session_seconds=body.session_seconds)
        _remember_idempotency(user_id, body.client_id, sub["id"])
        return pipeline.public_view(pipeline.enqueue_stage(sub))

    return await asyncio.to_thread(create)


def _owned_submission(sub_id: str, user: dict):
    sub = pipeline.load(sub_id)
    if not sub:
        raise HTTPException(status_code=404, detail="Submission not found (it may have expired or the server restarted).")
    if sub.get("user_id") != _user_id(user):
        raise HTTPException(status_code=404, detail="Submission not found.")
    return sub


@app.get("/submission/{sub_id}")
async def get_submission(sub_id: str, user: dict = Depends(verify_authenticated)):
    def read():
        sub = _owned_submission(sub_id, user)
        sub = pipeline.detect_lost_job(sub)
        return pipeline.public_view(sub)
    return await asyncio.to_thread(read)


# ---------------------------------------------------------------------------
# Review a saved attempt: transcript + temporary links to its recording(s).
# Allowed for the student who made it and for the teacher of that student's class.
# ---------------------------------------------------------------------------

async def _fetch_assessment_for_review(client, assessment_id: str):
    # Uses the app's shared HTTP client: its connection to Supabase stays open, so
    # this does not pay for a new TLS handshake on every review.
    headers = {"apikey": SUPABASE_SERVICE_ROLE_KEY, "Authorization": f"Bearer {SUPABASE_SERVICE_ROLE_KEY}"}
    resp = None
    for columns in ("id,student_id,mode,feedback,transcript", "id,student_id,mode,feedback"):
        resp = await client.get(f"{SUPABASE_URL}/rest/v1/assessments", headers=headers, params={
            "id": f"eq.{assessment_id}", "limit": 1,
            "select": f"{columns},student:students(class_id,class:classes(teacher_id))"})
        if resp.status_code == 200:
            rows = resp.json()
            return rows[0] if rows else None
        # 400 the first time usually means the optional transcript column is missing
    raise RuntimeError(f"Supabase query failed ({resp.status_code}): {resp.text[:200]}")


@app.get("/assessment/{assessment_id}/review")
@limiter.limit("60/minute")
async def review_assessment(request: Request, assessment_id: str, user: dict = Depends(verify_authenticated)):
    if not re.fullmatch(r"[A-Za-z0-9-]{1,64}", assessment_id):
        raise HTTPException(status_code=400, detail="Invalid assessment id")
    if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(status_code=500, detail="Supabase environment configuration missing.")
    client = request.app.state.http_client
    try:
        row = await _fetch_assessment_for_review(client, assessment_id)
    except Exception as e:
        print(f"Review lookup failed: {e}")
        raise HTTPException(status_code=502, detail="Could not load this attempt right now. Please try again.")
    if not row:
        raise HTTPException(status_code=404, detail="Attempt not found.")

    student_id = str(row.get("student_id"))
    teacher_id = (((row.get("student") or {}).get("class")) or {}).get("teacher_id")
    uid = _user_id(user)
    if uid != student_id and not (teacher_id and uid == str(teacher_id)):
        raise HTTPException(status_code=403, detail="You cannot view this attempt.")

    feedback = row.get("feedback") if isinstance(row.get("feedback"), dict) else {}
    paths = feedback.get("audio") if isinstance(feedback.get("audio"), dict) else {}
    # only ever sign recordings that belong to this attempt's own student
    wanted = {slot: path for slot, path in paths.items()
              if isinstance(path, str) and path.startswith(f"{student_id}/") and ".." not in path}

    async def sign(path):
        try:
            return await storage.signed_url_async(client, path)
        except Exception as e:  # noqa: BLE001
            print(f"Signing recording failed: {e}")
            return None

    urls = await asyncio.gather(*(sign(path) for path in wanted.values()))  # all clips at once
    audio = {slot: url for slot, url in zip(wanted.keys(), urls) if url}
    return {
        "id": row.get("id"),
        "mode": row.get("mode"),
        "transcript": row.get("transcript") or feedback.get("transcript"),
        "audio": audio,
        # recordings that existed for this attempt but were replaced by a newer one
        "audio_replaced": bool(paths) and len(audio) < len(paths),
    }


# ---------------------------------------------------------------------------
# Teacher export (Excel) - built on the server so it always has ALL records
# ---------------------------------------------------------------------------

@app.get("/teacher/export")
@limiter.limit("10/minute")
async def export_scores(
    request: Request,
    class_id: Optional[str] = None,
    mode: Optional[str] = None,
    material: Optional[str] = None,
    days: Optional[int] = None,
    search: Optional[str] = None,
    tz: int = 0,
    layout: str = "detailed",      # "detailed" (summary + all attempts) or "matrix"
    threshold: int = 75,           # pass mark for the matrix colours
    teacher: dict = Depends(verify_teacher),
):
    from fastapi.responses import Response
    from utils import export as export_mod

    if mode and mode != "all" and mode not in export_mod.MODE_LABELS:
        raise HTTPException(status_code=400, detail="Invalid mode")
    if days is not None and not (1 <= days <= 3650):
        raise HTTPException(status_code=400, detail="Invalid period")
    if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(status_code=500, detail="Supabase environment configuration missing.")

    try:
        classes, students, assessments = await asyncio.to_thread(
            export_mod.fetch_export_data, teacher.get("id"), class_id, mode, days)
    except PermissionError as e:
        raise HTTPException(status_code=403, detail=str(e))
    except Exception as e:
        print(f"Export failed: {e}")
        raise HTTPException(status_code=502, detail="Could not read scores from the database. Please try again.")

    if layout == "matrix":
        try:
            material_created = await asyncio.to_thread(export_mod.fetch_material_dates, classes)
        except Exception as e:
            # Only affects column order: fall back to "first used" order.
            print(f"Could not read material dates for the matrix: {e}")
            material_created = {}
        content, count = await asyncio.to_thread(
            export_mod.build_matrix_workbook, classes, students, assessments,
            mode=mode, material=material, search=search, days=days,
            tz_offset_minutes=tz, threshold=max(0, min(100, threshold)),
            material_created=material_created)
        return Response(
            content=content,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": 'attachment; filename="hrefspeak_score_matrix.xlsx"'},
        )

    teacher_name = (teacher.get("user_metadata") or {}).get("full_name") or teacher.get("email") or ""
    content, count = await asyncio.to_thread(
        export_mod.build_workbook, classes, students, assessments,
        mode=mode, material=material, search=search, days=days,
        tz_offset_minutes=tz, teacher_name=teacher_name)
    return Response(
        content=content,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="hrefspeak_scores.xlsx"',
                 "X-Record-Count": str(count),
                 "Access-Control-Expose-Headers": "X-Record-Count"},
    )


@app.post("/submission/{sub_id}/save")
@limiter.limit("20/minute")
async def save_submission(request: Request, sub_id: str, user: dict = Depends(verify_authenticated)):
    """Save a graded submission's score (used by modes that save on request, e.g. debate)."""
    sub = await asyncio.to_thread(_owned_submission, sub_id, user)
    if sub.get("status") != "completed":
        raise HTTPException(status_code=409, detail="This submission has not been graded yet.")
    ok = await asyncio.to_thread(pipeline.save_assessment, sub_id)
    if not ok:
        raise HTTPException(status_code=502, detail="Could not save the score right now. Please try again.")
    return {"saved": True}


@app.post("/submission/{sub_id}/retry")
@limiter.limit("20/minute")
async def retry_submission(request: Request, sub_id: str, user: dict = Depends(verify_authenticated)):
    """Continue a failed submission from the step where it stopped."""
    def retry():
        sub = _owned_submission(sub_id, user)
        if sub["status"] in pipeline.ACTIVE or sub["status"] == "completed":
            return pipeline.public_view(sub)
        if sub.get("transcript") and sub["mode"] in pipeline.GRADED_MODES:
            sub["stage"] = "grade"
        elif sub.get("mode") == "conversation":
            sub["stage"] = "grade"
        elif sub.get("audio_path") and os.path.exists(sub["audio_path"]):
            sub["stage"] = "transcribe"
        else:
            raise HTTPException(status_code=410, detail="The recording is no longer on the server. Please upload it again.")
        sub["needs_rerecord"] = False
        # Retrying students go to the front: they already waited their turn.
        return pipeline.public_view(pipeline.enqueue_stage(sub, at_front=True))
    return await asyncio.to_thread(retry)

# Research Test mode (pretest/posttest): see research_api.py
research_router, research_q_transcribe, research_q_score = build_research_router(
    verify_authenticated, verify_teacher, redis_conn)
app.include_router(research_router)


@app.get("/job/{job_id}")
async def get_job_status(job_id: str):
    """
    Check the status of a background job.
    """
    try:
        job = await asyncio.to_thread(Job.fetch, job_id, connection=redis_conn)
    except Exception:
        raise HTTPException(status_code=404, detail="Job not found")

    if job.is_finished:
        result = job.result
        # If the result is a Pydantic model, convert to dict
        if hasattr(result, "model_dump"):
            result = result.model_dump()
        # For transcribe, it returns a string text, we want {"text": ...}
        elif isinstance(result, str) and job.func_name and "transcribe" in job.func_name:
            result = {"text": result}
            
        return {"status": "completed", "result": result}
    elif job.is_failed:
        # Log the full error server-side, return a generic message to the client
        print(f"[JOB FAILED] {job_id}: {job.exc_info}")
        
        # Detect if it was a rate limit exhaustion (Gemini 429)
        if job.exc_info and "429" in str(job.exc_info):
            _match = re.search(r'retry in (\d+(?:\.\d+)?)s', str(job.exc_info), re.IGNORECASE)
            _ttl = int(float(_match.group(1))) + 10 if _match else 60
            redis_conn.setex("ai_quota_exhausted", _ttl, "true")
            return {"status": "failed", "error": "AI provider rate limit reached. Please wait a minute and try again."}
            
        return {"status": "failed", "error": "Evaluation failed. Please try again."}
    else:
        position = job.get_position()
        return {
            "status": job.get_status(), # e.g. 'queued', 'started', 'deferred', 'scheduled'
            "position": position + 1 if position is not None else None
        }

if __name__ == "__main__":
    import uvicorn
    port = int(os.environ.get("PORT", 7860 if os.environ.get("SPACE_ID") else 8000))
    # Disable reload in production (when PORT is specified or running in Hugging Face Spaces)
    reload = False if (os.environ.get("PORT") or os.environ.get("SPACE_ID")) else True
    uvicorn.run("main:app", host="0.0.0.0", port=port, reload=reload)
