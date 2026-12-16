import { useCallback, useEffect, useState } from 'react';
import { UserPlus } from 'lucide-react';
import { supabaseAdmin as supabase } from '../../utils/supabaseClient';
import { useConfirm } from '../UI/ConfirmModal';
import { Button } from '../UI/Button';
import { Alert } from '../UI/Alert';
import { Badge } from '../UI/Badge';
import { Field, Input, Select } from '../UI/Field';
import Spinner from '../UI/Spinner';

const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:8000';

/**
 * Who teaches in HreFSpeak (admins only). On the shared HreF login a teacher is a staff member with the HreFSpeak role
 * "teacher" (or "admin") on the school list, added here by their NIK. There is no self sign-up.
 */
async function adminApi(path, body) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Your login has expired. Please log in again.');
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

export function TeachersTab() {
  const confirm = useConfirm();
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
    fetchTeachers()
      .catch((err) => setErrorMsg(err.message))
      .finally(() => setLoading(false));
  }, [fetchTeachers]);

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

  if (loading) {
    return (
      <div className="py-20 flex justify-center">
        <Spinner message="Loading teachers..." />
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {errorMsg && <Alert tone="error" onClose={() => setErrorMsg('')}>{errorMsg}</Alert>}
      {notice && <Alert tone="success" onClose={() => setNotice('')}>{notice}</Alert>}

      <section className="bg-surface border border-line rounded-xl p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="text-lg font-semibold">Add a teacher</h2>
          <p className="text-sm text-ink-muted">Add a teacher by NIK. Someone already on HreF keeps their password. Someone new to HreF needs a name, and their NIK is their first password.</p>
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
        <h2 className="text-lg font-semibold">
          Teachers <span className="text-ink-subtle font-normal tabular-nums">({teachers.length})</span>
        </h2>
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
    </div>
  );
}

export default TeachersTab;
