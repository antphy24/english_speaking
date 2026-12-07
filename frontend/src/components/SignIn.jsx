import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Key, LogIn, Users } from 'lucide-react';
import { supabase } from '../utils/supabaseClient';
import { loginEmailOf, loginIdOf, PORTAL_URL } from '../utils/loginId';
import { whoAmI, changeMyPassword, loadMyStudent, chooseStudent, signOut } from '../utils/me';
import { Button } from './UI/Button';
import { Field, Input } from './UI/Field';
import { Alert } from './UI/Alert';
import { Logo, InstituteLine } from './UI/Logo';
import Spinner from './UI/Spinner';

/**
 * One sign-in for everyone, on the shared HreF login: students type their NIS, teachers their NIK, with the
 * same password as in the other HreF apps. Someone already signed in at the Portal (or another HreF app) skips
 * the form. After sign-in each person goes to their own place:
 *   student -> /practice (after picking a class when they are in more than one)
 *   teacher, admin -> /teacher/dashboard (admins coming from /admin/login -> /admin/dashboard)
 *   research scorer -> /scorer
 * area: "student" | "teacher" | "admin" only changes the wording and where an admin lands.
 */
const WORDING = {
  student: { title: 'Log in', lead: 'Practise speaking English and get feedback on every attempt.' },
  teacher: { title: 'Teacher log in', lead: "Manage classes, materials and your students' results." },
  admin: { title: 'Admin log in', lead: 'Manage who teaches in HreFSpeak.' },
};

export function SignIn({ area = 'student' }) {
  const navigate = useNavigate();
  const [step, setStep] = useState('checking'); // checking | form | password | class | no-access
  const [typedId, setTypedId] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [classes, setClasses] = useState([]);
  const [me, setMe] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const goOn = async (who) => {
    if (who.mustChangePassword) { setMe(who); setStep('password'); return; }
    if (who.role === 'scorer') { navigate('/scorer'); return; }
    if (who.role === 'teacher' || who.role === 'admin') {
      navigate(area === 'admin' && who.role === 'admin' ? '/admin/dashboard' : '/teacher/dashboard');
      return;
    }
    if (who.role === 'student') {
      const { all } = await loadMyStudent();
      if (all.length > 1) { setClasses(all); setStep('class'); return; }
      navigate('/practice');
      return;
    }
    setMe(who);
    setStep('no-access');
  };

  // Already signed in (here, at the Portal or in another HreF app on the same domain): skip the form.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) { if (!cancelled) setStep('form'); return; }
        const who = await whoAmI();
        if (cancelled) return;
        if (!who) { setStep('form'); return; }
        await goOn(who);
      } catch (err) {
        if (!cancelled) { setError(err.message); setStep('form'); }
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleLogin = async (e) => {
    e.preventDefault();
    const email = loginEmailOf(typedId);
    if (!email || !password || (!typedId.includes('@') && !loginIdOf(typedId))) {
      setError('Enter your NIS (or NIK) and password.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const { error: loginError } = await supabase.auth.signInWithPassword({ email, password });
      if (loginError) throw new Error('Wrong NIS or password. Check them and try again.');
      const who = await whoAmI();
      await goOn(who || {});
    } catch (err) {
      setError(err.message || 'Could not log in. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordChange = async (e) => {
    e.preventDefault();
    if (newPassword.length < 6) { setError('Password must be at least 6 characters long.'); return; }
    if (newPassword !== confirmPassword) { setError('Passwords do not match.'); return; }
    setBusy(true);
    setError('');
    try {
      await changeMyPassword(newPassword);
      await goOn({ ...me, mustChangePassword: false });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const useOtherLogin = async () => {
    await signOut();
    setPassword('');
    setError('');
    setStep('form');
  };

  const shell = (children) => (
    <div className="min-h-screen bg-canvas text-ink flex flex-col items-center px-4 py-10 sm:py-16">
      <div className="w-full max-w-[420px] flex-1 flex flex-col">{children}</div>
      <InstituteLine className="pt-6" />
    </div>
  );

  if (step === 'checking') {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center">
        <Spinner size="lg" message="" />
      </div>
    );
  }

  if (step === 'password') {
    return shell(
      <>
        <div className="flex flex-col items-center text-center gap-3 mb-7">
          <div className="w-12 h-12 rounded-full bg-brand-tint text-brand-ink flex items-center justify-center">
            <Key className="w-6 h-6" aria-hidden="true" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Set a new password</h1>
          <p className="text-[15px] text-ink-muted leading-relaxed">
            Replace the starting password with your own. It is your password for every HreF app.
          </p>
        </div>
        <form onSubmit={handlePasswordChange} className="bg-surface border border-line rounded-2xl p-5 sm:p-6 flex flex-col gap-5">
          {error && <Alert tone="error">{error}</Alert>}
          <Field label="New password" hint="At least 6 characters.">
            <Input type="password" required autoComplete="new-password" value={newPassword}
                   onChange={(e) => setNewPassword(e.target.value)} />
          </Field>
          <Field label="Type it again">
            <Input type="password" required autoComplete="new-password" value={confirmPassword}
                   onChange={(e) => setConfirmPassword(e.target.value)} />
          </Field>
          <Button type="submit" size="lg" fullWidth loading={busy}>
            {busy ? 'Saving...' : 'Save and continue'}
          </Button>
        </form>
      </>
    );
  }

  if (step === 'class') {
    return shell(
      <>
        <div className="flex flex-col items-center text-center gap-3 mb-7">
          <div className="w-12 h-12 rounded-full bg-brand-tint text-brand-ink flex items-center justify-center">
            <Users className="w-6 h-6" aria-hidden="true" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Choose your class</h1>
          <p className="text-[15px] text-ink-muted">You are in more than one class. Your practice counts for the one you choose.</p>
        </div>
        <div className="bg-surface border border-line rounded-2xl p-2 flex flex-col">
          {classes.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => { chooseStudent(s.id); navigate('/practice'); }}
              className="flex items-center justify-between gap-3 min-h-[52px] px-4 rounded-xl text-left hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <span className="font-semibold">{s.class?.class_name || 'Class'}</span>
              <span className="text-sm text-ink-subtle">{s.class?.grade_level && s.class.grade_level !== 'General' ? s.class.grade_level : ''}</span>
            </button>
          ))}
        </div>
      </>
    );
  }

  if (step === 'no-access') {
    return shell(
      <>
        <div className="flex flex-col items-center text-center gap-4 mb-7">
          <Logo size="lg" />
          <h1 className="text-2xl font-bold tracking-tight">No HreFSpeak access yet</h1>
          <p className="text-[15px] text-ink-muted leading-relaxed">
            {me?.name ? `${me.name}, your` : 'Your'} HreF login works, but you are not in a HreFSpeak class.
            Ask your English teacher to add you.
          </p>
        </div>
        <div className="flex flex-col gap-3">
          <Button size="lg" fullWidth onClick={() => { window.location.href = PORTAL_URL; }}>Go to your HreF apps</Button>
          <Button variant="subtle" size="lg" fullWidth onClick={useOtherLogin}>Use another login</Button>
        </div>
      </>
    );
  }

  const words = WORDING[area] || WORDING.student;
  return shell(
    <>
      <div className="flex flex-col items-center text-center gap-4 mb-7">
        <Logo size="lg" />
        <div className="space-y-1.5">
          <h1 className="text-[26px] font-bold tracking-tight">{words.title}</h1>
          <p className="text-[15px] text-ink-muted">{words.lead}</p>
        </div>
      </div>

      <form onSubmit={handleLogin} className="bg-surface border border-line rounded-2xl p-5 sm:p-6 flex flex-col gap-5">
        {error && <Alert tone="error">{error}</Alert>}
        <Field label="NIS or NIK" htmlFor="login-id" hint="Students: your NIS. Teachers: your NIK.">
          <Input
            id="login-id"
            type="text"
            required
            value={typedId}
            onChange={(e) => { setTypedId(e.target.value); setError(''); }}
            autoComplete="username"
            spellCheck={false}
            autoCapitalize="none"
          />
        </Field>
        <Field label="Password" hint="The same password as in your other HreF apps. The first time, it is your NIS or NIK.">
          <Input type="password" required autoComplete="current-password" value={password}
                 onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Button type="submit" size="lg" fullWidth loading={busy} icon={LogIn}>
          {busy ? 'Logging in...' : 'Log in'}
        </Button>
      </form>

      <p className="mt-auto pt-10 text-center text-sm text-ink-muted">
        Forgot your password? Ask your teacher to reset it.
      </p>
    </>
  );
}

export default SignIn;
