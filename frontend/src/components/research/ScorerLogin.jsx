import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LogIn } from 'lucide-react';
import { Button } from '../UI/Button';
import { Field, Input } from '../UI/Field';
import { Alert } from '../UI/Alert';
import { PublicShell } from '../UI/PublicShell';
import { supabaseScorer } from '../../utils/supabaseClient';
import { scorerEmail } from '../../utils/researchApi';

export default function ScorerLogin() {
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    supabaseScorer.auth.getSession().then(({ data: { session } }) => {
      if (session?.user?.user_metadata?.role === 'scorer') navigate('/scorer');
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const { data, error: err } = await supabaseScorer.auth.signInWithPassword({ email: scorerEmail(username), password });
      if (err) throw new Error('Wrong username or password.');
      if (data.user?.user_metadata?.role !== 'scorer') {
        await supabaseScorer.auth.signOut();
        throw new Error('This is not a scorer account.');
      }
      navigate('/scorer');
    } catch (e2) {
      setError(e2.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <PublicShell>
      <form onSubmit={submit} className="bg-surface border border-line rounded-2xl p-5 sm:p-6 flex flex-col gap-5 shadow-card">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Scorer log in</h1>
          <p className="mt-1 text-sm text-ink-muted">Use the username and password your teacher gave you.</p>
        </div>
        {error && <Alert tone="error">{error}</Alert>}
        <Field label="Username">
          <Input value={username} onChange={(e) => setUsername(e.target.value)} autoCapitalize="none" autoComplete="username" required />
        </Field>
        <Field label="Password">
          <Input value={password} onChange={(e) => setPassword(e.target.value)} type="password" autoComplete="current-password" required />
        </Field>
        <Button type="submit" size="lg" fullWidth icon={LogIn} loading={loading}>
          {loading ? 'Logging in...' : 'Log in'}
        </Button>
      </form>
    </PublicShell>
  );
}
