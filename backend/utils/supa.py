"""
HreFSpeak on href-school, the Supabase project shared by every HreF app.

HreFSpeak's tables live in their own schema there (SUPABASE_DB_SCHEMA, "speak"). PostgREST picks the schema from
the Accept-Profile / Content-Profile headers, so every HTTP client in the backend gets `schema_hooks()`: requests
to /rest/v1/ that do not name a schema themselves are sent to SUPABASE_DB_SCHEMA. Without the setting (or with
"public") nothing changes, so the old project keeps working during the fallback window.

Logins are shared too: students sign in with their NIS, staff with their NIK. Behind it is the email
<login_id>@id.href.institute, the same rule as src/lib/login-id.ts in the other apps.
"""
import os
import re

DB_SCHEMA = (os.getenv("SUPABASE_DB_SCHEMA") or "public").strip() or "public"
LOGIN_DOMAIN = (os.getenv("LOGIN_DOMAIN") or "id.href.institute").strip()
APP = "speak"  # the app's key in core.app_access


def _add_profile(request):
    if DB_SCHEMA == "public" or "/rest/v1/" not in request.url.path:
        return
    if "Accept-Profile" not in request.headers:
        request.headers["Accept-Profile"] = DB_SCHEMA
    if request.method not in ("GET", "HEAD") and "Content-Profile" not in request.headers:
        request.headers["Content-Profile"] = DB_SCHEMA


async def _add_profile_async(request):
    _add_profile(request)


def schema_hooks(is_async: bool = False) -> dict:
    """event_hooks for an httpx client: points /rest/v1/ requests at HreFSpeak's schema."""
    return {"request": [_add_profile_async if is_async else _add_profile]}


def core_headers(headers: dict, write: bool = False) -> dict:
    """The same headers, aimed at the shared core schema (core.people, core.app_access)."""
    out = {**headers, "Accept-Profile": "core"}
    if write:
        out["Content-Profile"] = "core"
    return out


def login_id_of(raw) -> str:
    """04.0985.2025 -> 409852025: lower case, letters and digits only, no leading zeros for numbers."""
    t = re.sub(r"[^a-z0-9]", "", str(raw or "").lower())
    return re.sub(r"^0+(?=\d)", "", t) if t.isdigit() else t


def login_email_of(raw):
    lid = login_id_of(raw)
    return f"{lid}@{LOGIN_DOMAIN}" if lid else None


_PW_UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ"
_PW_LOWER = "abcdefghijkmnpqrstuvwxyz"
_PW_DIGITS = "23456789"


def starting_password(login_id: str = "") -> str:
    """
    A random first password for a new login, or after a reset: 12 characters without look-alikes, with at least
    one capital, one small letter and one digit. Never derived from the NIS or NIK, which other people can know.
    (login_id is ignored; it stays in the signature for the callers.)
    """
    import secrets
    alphabet = _PW_UPPER + _PW_LOWER + _PW_DIGITS
    while True:
        pw = "".join(secrets.choice(alphabet) for _ in range(12))
        if any(c in _PW_UPPER for c in pw) and any(c in _PW_LOWER for c in pw) and any(c in _PW_DIGITS for c in pw):
            return pw
