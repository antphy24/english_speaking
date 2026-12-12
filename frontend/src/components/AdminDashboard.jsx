import { useState, useEffect, useCallback } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { LogOut, Users, Shield, UserPlus, ArrowLeft } from 'lucide-react';
import { supabaseAdmin as supabase } from '../utils/supabaseClient';
import { whoAmI, signOut } from '../utils/me';
import { useConfirm } from './UI/ConfirmModal';
import { Button } from './UI/Button';
import { Alert } from './UI/Alert';
import { Badge } from './UI/Badge';
import { Field, Input, Select } from './UI/Field';
import { Logo } from './UI/Logo';
import { StatTile } from './UI/StatTile';
import Spinner from './UI/Spinner';
import { portalLoginUrl } from '../utils/portal';

const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:8000';

/**
 * Who teaches in HreFSpeak. On the shared HreF login a teacher is a staff member with the HreFSpeak role
 * "teacher" (or "admin") on the school list, added here by their NIK. There is no self sign-up any more.
 */
async function adminApi(path, body) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Your session expired. Please log in again.');
  const res = await fetch(`${API_BASE}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${session.access_token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch { /* empty */ }
  if (!res.ok) throw new Error(data?.detail || 'Something went wrong. Please try again.');
  return data;
}

export function AdminDashboard() {
  const navigate = useNavigate();
  const confirm = useConfirm();
  const [me, setMe] = useState(null);
  const [teachers, setTeachers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [notice, setNotice] = useState('');
  const [newId, setNewId] = useState('');
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState('teacher');
  const [busy, setBusy] = useState(false);

  const fetchTeachers = useCallback(async () => {
    const data = await adminApi('/admin/teachers');
    setTeachers(data.teachers || []);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const who = await whoAmI();
        if (!who || who.role !== 'admin') {
          navigate('/admin/login');
          return;
        }
        setMe(who);
        await fetchTeachers();
      } catch (err) {
        setErrorMsg(err.message);
      } finally {
        setLoading(false);
      }
    })();
  }, [navigate, fetchTeachers]);

  const addTeacher = async (e) => {
    e.preventDefault();
    if (!newId.trim()) return;
    setBusy(true);
    setErrorMsg('');
    setNotice('');
    try {
      const res = await adminApi('/admin/teachers', { id: newId.trim(), role: newRole, name: newName.trim() || null });
      setNotice(res.password
        ? `${res.name} can now log in with NIK ${newId.trim()} and the starting password ${res.password}.`
        : `${res.name} can now log in with their HreF password.`);
      setNewId('');
      setNewName('');
      await fetchTeachers();
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  };

  const changeRole = async (t, role) => {
    if (role === null) {
      const ok = await confirm({
        title: 'Remove teacher access',
        message: `Remove HreFSpeak teacher access for "${t.name}"? Their classes and results stay.`,
        confirmLabel: 'Remove access',
        variant: 'danger',
      });
      if (!ok) return;
    }
    setErrorMsg('');
    setNotice('');
    try {
      await adminApi('/admin/teachers', { id: t.loginId, role });
      await fetchTeachers();
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const handleSignOut = async () => {
    await signOut();
    // Logged out of every HreF app in this browser: the portal's login.
    window.location.assign(portalLoginUrl());
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center">
        <Spinner size="lg" message="Loading..." />
      </div>
    );
  }

  const admins = teachers.filter((t) => t.role === 'admin').length;

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <nav className="border-b border-line bg-surface sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <Logo size="sm" markOnly />
            <div className="leading-tight">
              <h1 className="font-bold text-base">HreFSpeak admin</h1>
              <p className="text-xs text-ink-subtle">Teachers</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Link to="/teacher/dashboard" className="hidden sm:inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-[10px] text-sm font-semibold text-ink-muted hover:bg-surface-muted hover:text-ink">
              <ArrowLeft className="w-4 h-4" aria-hidden="true" /> Teacher dashboard
            </Link>
            <span className="hidden md:inline text-sm font-medium text-ink-muted px-2">{me?.name}</span>
            <Button variant="subtle" size="sm" icon={LogOut} onClick={handleSignOut}>Sign out</Button>
          </div>
        </div>
      </nav>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
        {errorMsg && <Alert tone="error">{errorMsg}</Alert>}
        {notice && <Alert tone="success">{notice}</Alert>}

        <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
          <StatTile label="Teachers" value={teachers.length} icon={Users} />
          <StatTile label="Admins" value={admins} icon={Shield} />
        </div>

        <section className="bg-surface border border-line rounded-xl p-5 sm:p-6 space-y-4">
          <div>
            <h2 className="text-lg font-bold">Add a teacher</h2>
            <p className="text-sm text-ink-muted">By NIK. Someone already on HreF keeps their password; someone new to HreF needs a name and starts with their NIK as the password.</p>
          </div>
          <form onSubmit={addTeacher} className="grid gap-4 sm:grid-cols-[1fr_1fr_10rem_auto] sm:items-end">
            <Field label="NIK">
              <Input value={newId} onChange={(e) => setNewId(e.target.value)} required autoComplete="off" spellCheck={false} />
            </Field>
            <Field label="Full name (if new to HreF)">
              <Input value={newName} onChange={(e) => setNewName(e.target.value)} autoComplete="off" />
            </Field>
            <Field label="Role">
              <Select value={newRole} onChange={(e) => setNewRole(e.target.value)}>
                <option value="teacher">Teacher</option>
                <option value="admin">Admin</option>
              </Select>
            </Field>
            <Button type="submit" icon={UserPlus} loading={busy}>Add</Button>
          </form>
        </section>

        <section className="space-y-4">
          <h2 className="text-lg font-bold">Teachers</h2>
          <div className="bg-surface border border-line rounded-xl overflow-x-auto shadow-card">
            <table className="w-full text-left text-sm">
              <thead className="bg-surface-muted text-ink-muted text-[13px] border-b border-line">
                <tr>
                  <th className="py-3 px-6 font-medium">Name</th>
                  <th className="py-3 px-6 font-medium">NIK</th>
                  <th className="py-3 px-6 font-medium">Role</th>
                  <th className="py-3 px-6 font-medium text-right">Classes</th>
                  <th className="py-3 px-6 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {teachers.length === 0 ? (
                  <tr><td colSpan="5" className="py-8 text-center text-ink-subtle">No teachers yet.</td></tr>
                ) : teachers.map((t) => (
                  <tr key={t.loginId} className="hover:bg-surface-muted transition">
                    <td className="py-4 px-6 font-medium text-ink">{t.name}{t.isMe && <span className="text-ink-subtle font-normal"> (you)</span>}</td>
                    <td className="py-4 px-6 text-ink-muted tabular-nums">{t.loginId}</td>
                    <td className="py-4 px-6">
                      <Badge tone={t.role === 'admin' ? 'brand' : 'neutral'}>{t.role === 'admin' ? 'Admin' : 'Teacher'}</Badge>
                    </td>
                    <td className="py-4 px-6 text-right tabular-nums text-ink-muted">{t.classes}</td>
                    <td className="py-4 px-6">
                      {!t.isMe && (
                        <div className="flex justify-end gap-2">
                          <Button variant="secondary" size="sm" onClick={() => changeRole(t, t.role === 'admin' ? 'teacher' : 'admin')}>
                            {t.role === 'admin' ? 'Make teacher' : 'Make admin'}
                          </Button>
                          <Button variant="danger-outline" size="sm" onClick={() => changeRole(t, null)}>Remove</Button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}

export default AdminDashboard;
