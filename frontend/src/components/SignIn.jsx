import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Users } from 'lucide-react';
import { supabase } from '../utils/supabaseClient';
import { PORTAL_URL } from '../utils/loginId';
import { goToPortalLogin, portalPasswordUrl } from '../utils/portal';
import { whoAmI, loadMyStudent, chooseStudent, signOut } from '../utils/me';
import { Button } from './UI/Button';
import { Alert } from './UI/Alert';
import { Logo, InstituteLine } from './UI/Logo';
import Spinner from './UI/Spinner';

/**
 * The way in for everyone, at /, /login, /student/login, /teacher/login and /admin/login. HreFSpeak has no login
 * form of its own: people log in at the href.institute portal, with the same NIS/NIK and password as in the other
 * HreF apps, and come back here. A first password is changed at the portal too. Then each person goes to their
 * own place:
 *   student -> /practice (after picking a class when they are in more than one)
 *   teacher, admin -> /teacher/dashboard (admins coming from /admin/login -> /admin/dashboard)
 *   research scorer -> /scorer (scorers log in at /scorer/login, which stays separate)
 * area: "student" | "teacher" | "admin" only changes where an admin lands.
 */
export function SignIn({ area = 'student' }) {
  const navigate = useNavigate();
  const [step, setStep] = useState('checking'); // checking | class | no-access | error
  const [classes, setClasses] = useState([]);
  const [me, setMe] = useState(null);
  const [error, setError] = useState('');

  const goOn = async (who) => {
    // Back to this same address afterwards, so the person lands where they were going.
    if (who.mustChangePassword) { window.location.replace(portalPasswordUrl(window.location.href)); return; }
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

  // Signed in at the portal (or in another HreF app on the same domain): carry on. Signed out: the portal's login.
  const check = async () => {
    setStep('checking');
    setError('');
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { goToPortalLogin(); return; }
      const who = await whoAmI();
      if (!who) { goToPortalLogin(); return; }
      await goOn(who);
    } catch (err) {
      setError(err.message || 'Could not check your account. Please try again.');
      setStep('error');
    }
  };

  useEffect(() => {
    check();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Logs out of every HreF app in this browser, then the portal's login, which sends them back here.
  const useOtherLogin = async () => {
    await signOut();
    goToPortalLogin();
  };

  const shell = (children) => (
    <div className="min-h-screen bg-canvas text-ink flex flex-col items-center px-4 py-10 sm:py-16">
      <div className="w-full max-w-[420px] flex-1 flex flex-col">{children}</div>
      <InstituteLine className="pt-6" />
    </div>
  );

  if (step === 'error') {
    return shell(
      <>
        <div className="flex justify-center mb-7">
          <Logo size="lg" />
        </div>
        <div className="flex flex-col gap-4">
          <Alert tone="error">{error}</Alert>
          <Button size="lg" fullWidth onClick={check}>Try again</Button>
        </div>
      </>
    );
  }

  if (step === 'class') {
    return shell(
      <>
        <div className="flex flex-col items-center text-center gap-3 mb-7">
          <div className="w-12 h-12 rounded-full bg-surface-muted text-ink-muted flex items-center justify-center">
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
              className="flex items-center justify-between gap-3 min-h-[52px] px-4 rounded-[10px] text-left hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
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

  // Still checking, or on the way to the portal or to the person's own page.
  return (
    <div className="min-h-screen bg-canvas flex items-center justify-center">
      <Spinner size="lg" message="" />
    </div>
  );
}

export default SignIn;
