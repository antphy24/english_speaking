import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../utils/supabaseClient';
import { loadMyStudent, signOut } from '../utils/me';
import ModeReadAloud from './ModeReadAloud';
import ModeQA from './ModeQA';
import ModeConversation from './ModeConversation';
import ModeDebate from './ModeDebate';
import ModeMattering from './ModeMattering';
import Leaderboard from './Leaderboard';
import { BookOpen, HelpCircle, MessageSquare, Award, Gavel, Lightbulb, History, Sun } from 'lucide-react';
import { SidebarShell } from './UI/SidebarShell';
import { PageHeader } from './UI/PageHeader';
import { Button } from './UI/Button';
import { useToast } from './UI/Toast';
import Spinner from './UI/Spinner';
import { useConfirm } from './UI/ConfirmModal';
import useActivityTracker from '../hooks/useActivityTracker';
import useBeforeUnload from '../hooks/useBeforeUnload';
import { AIStatusRow } from './AIStatusBadge';
import SubmissionReview from './UI/SubmissionReview';
import StudentTestBanner from './research/StudentTestBanner';
import { resolveTimers, DEFAULT_TIMERS } from '../utils/timerSettings';
import { portalLoginUrl, portalPasswordUrl } from '../utils/portal';
import { todayLabel } from '../utils/today';
import { TodayTab } from './student/TodayTab';
import { ClassSwitcher } from './student/ClassSwitcher';

const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:8000';

const MODE_ICONS = {
  read_aloud: BookOpen,
  qa: HelpCircle,
  conversation: MessageSquare,
  debate: Gavel,
  mattering: Lightbulb,
};

// Today first, then the five practice modes, then progress.
const NAV_GROUPS = [
  { items: [{ key: 'today', label: 'Today', icon: Sun }] },
  {
    label: 'Practice',
    items: [
      { key: 'read_aloud', label: 'Read Aloud', icon: BookOpen },
      { key: 'qa', label: 'Q&A', icon: HelpCircle },
      { key: 'conversation', label: 'Conversation', icon: MessageSquare },
      { key: 'debate', label: 'Debate', icon: Gavel },
      { key: 'mattering', label: 'Mattering', icon: Lightbulb },
    ],
  },
  { label: 'Progress', items: [{ key: 'leaderboard', label: 'Leaderboard', icon: Award }] },
];

const PAGE_INFO = {
  read_aloud: { title: 'Read Aloud', description: 'Read a paragraph aloud and get your accuracy score.' },
  qa: { title: 'Q&A', description: 'Answer questions out loud, one after another.' },
  conversation: { title: 'Conversation', description: 'Talk with an AI partner, then get a score for the whole conversation.' },
  debate: { title: 'Debate', description: 'Prepare a case, give your speech and get feedback.' },
  mattering: { title: 'Mattering', description: 'Make one argument, then answer the other side.' },
  leaderboard: { title: 'Leaderboard', description: 'Your saved scores and how your class is doing.' },
};

const MODE_BLURBS = Object.fromEntries(Object.keys(MODE_ICONS).map((mode) => [mode, PAGE_INFO[mode].description]));

// Pages that are not a practice session: no activity tracking and no warning on leaving.
const NOT_PRACTICE = ['today', 'leaderboard'];

export function PracticeArea() {
  const navigate = useNavigate();
  const confirm = useConfirm();
  const toast = useToast();

  const [student, setStudent] = useState(null);
  const [classes, setClasses] = useState([]);
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [activeTab, setActiveTab] = useState('today'); // 'today' | 'read_aloud' | 'qa' | 'conversation' | 'debate' | 'mattering' | 'leaderboard'
  const [customMaterials, setCustomMaterials] = useState([]);
  const [timers, setTimers] = useState(DEFAULT_TIMERS); // Debate times set by the teacher for this class (Q&A / Mattering times come with each material)

  // Verification state for scores saving
  const [isSaving, setIsSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState(''); // '' | 'saving' | 'success' | 'error'

  // "My last submission" review panel: null (closed) or { assessment, message }
  const [lastSubmission, setLastSubmission] = useState(null);
  const [loadingLast, setLoadingLast] = useState(false);

  const sessionStartTimeRef = React.useRef(Date.now());

  // Activity Tracking
  const { activeSeconds, idleSeconds, isActive } = useActivityTracker({
    studentId: student?.id,
    classId: student?.class_id,
    activeMode: NOT_PRACTICE.includes(activeTab) ? null : activeTab
  });

  useEffect(() => {
    // Reset assessment duration timer when mode changes
    sessionStartTimeRef.current = Date.now();
  }, [activeTab, loadingAuth]);

  const shouldWarnOnUnload = !NOT_PRACTICE.includes(activeTab);
  useBeforeUnload(shouldWarnOnUnload, "You have an active practice session. Are you sure you want to leave?");

  const readAloudMaterials = useMemo(() => customMaterials.filter(m => m.mode === 'read_aloud'), [customMaterials]);
  const qaMaterials = useMemo(() => customMaterials.filter(m => m.mode === 'qa'), [customMaterials]);
  const conversationMaterials = useMemo(() => customMaterials.filter(m => m.mode === 'conversation'), [customMaterials]);
  const debateMaterials = useMemo(() => customMaterials.filter(m => m.mode === 'debate'), [customMaterials]);
  const matteringMaterials = useMemo(() => customMaterials.filter(m => m.mode === 'mattering'), [customMaterials]);

  useEffect(() => {
    const checkAuth = async () => {
      setLoadingAuth(true);
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        navigate('/student/login');
        return;
      }

      // The signed-in person's class row (shared HreF login: one row per class, the picked one is remembered)
      let profile = null;
      let allClasses = [];
      try {
        ({ student: profile, all: allClasses } = await loadMyStudent());
      } catch (error) {
        console.error('Could not load the student profile:', error);
      }
      if (!profile) {
        // Not in a HreFSpeak class (or a teacher): the sign-in page explains and routes them.
        navigate('/student/login');
        return;
      }

      setStudent(profile);
      setClasses(allClasses);

      // Fetch custom class practice materials
      try {
        const { data: materialsData, error: materialsErr } = await supabase
          .from('custom_materials')
          .select('*')
          .or(`class_id.eq.${profile.class_id},and(class_id.is.null,grade_level.eq.${profile.class?.grade_level || 'General'})`);
        
        if (!materialsErr && materialsData) {
          setCustomMaterials(materialsData);
        }
      } catch (err) {
        console.error('Failed to load custom materials:', err);
      }

      setLoadingAuth(false);
    };

    checkAuth();
  }, [navigate]);

  // The teacher can change the Debate times for the class at any time, so read
  // them again whenever that tab is opened. Any problem (for example the database
  // not updated yet) simply keeps the default times.
  useEffect(() => {
    if (!student?.class_id || activeTab !== 'debate') return undefined;
    let cancelled = false;
    (async () => {
      try {
        const { data, error } = await supabase
          .from('classes')
          .select('timer_settings')
          .eq('id', student.class_id)
          .maybeSingle();
        if (!cancelled && !error) setTimers(resolveTimers(data?.timer_settings));
      } catch {
        /* keep the defaults */
      }
    })();
    return () => { cancelled = true; };
  }, [activeTab, student?.class_id]);

  const handleSignOut = async () => {
    const confirmed = await confirm({
      title: 'Log out',
      message: 'Log out of HreFSpeak in this browser?',
      confirmLabel: 'Log out',
      variant: 'logout',
    });
    if (confirmed) {
      await signOut();
      // Logged out of HreFSpeak in this browser (other HreF apps keep their session): the portal's login.
      window.location.assign(portalLoginUrl());
    }
  };

  // Latest saved attempt of the mode the student is looking at
  const openLastSubmission = async () => {
    if (!student?.id || loadingLast) return;
    setLoadingLast(true);
    try {
      const { data, error } = await supabase
        .from('assessments')
        .select('*')
        .eq('student_id', student.id)
        .eq('mode', activeTab)
        .order('created_at', { ascending: false })
        .limit(1);
      if (error) throw error;
      setLastSubmission({ assessment: data?.[0] || null });
    } catch (err) {
      console.error('Failed to load the last submission:', err);
      setLastSubmission({ assessment: null, message: 'Could not load your last submission. Check your connection and try again.' });
    } finally {
      setLoadingLast(false);
    }
  };

  const getSessionSeconds = () => Math.round((Date.now() - sessionStartTimeRef.current) / 1000);

  // Scores are normally saved by the server right after grading ({ alreadySaved: true }).
  // The direct browser write below is only a fallback.
  const handleSaveScore = async (mode, scoreData, { alreadySaved = false } = {}) => {
    if (alreadySaved) {
      setSaveStatus('success');
      sessionStartTimeRef.current = Date.now();
      return;
    }
    setIsSaving(true);
    setSaveStatus('saving');
    try {
      if (!student || !student.id) throw new Error('No active student session.');

      // Map score value to integer
      let rawScore = 0;
      if (mode === 'read_aloud') {
        rawScore = scoreData.accuracy_score;
      } else if (mode === 'mattering') {
        rawScore = scoreData.speaker_score; // debate speaker scale, 69-81 (75 = average)
      } else if (mode === 'debate') {
        rawScore = scoreData.finalScore; // pre-calculated 100-point scale in frontend component
      } else if (mode === 'qa' && scoreData.rubric === 'brown') {
        rawScore = scoreData.nilai; // research rubric: total / 25 x 100
      } else {
        const subScores = mode === 'qa'
          ? [scoreData.fluency, scoreData.lexical_resource, scoreData.grammatical_range, scoreData.pronunciation]
          : [scoreData.fluency_and_coherence, scoreData.lexical_resource, scoreData.grammatical_range, scoreData.pronunciation, scoreData.interactive_communication];
        rawScore = subScores.reduce((a, b) => a + b, 0) / subScores.length;
      }

      const row = {
        student_id: student.id,
        mode: mode,
        score: Math.round(rawScore),
        feedback: scoreData,
        duration_seconds: getSessionSeconds(),
      };

      let { error } = await supabase.from('assessments').insert(row);
      if (error) {
        // Usually an expired login in a background tab: refresh it and try once more.
        await supabase.auth.refreshSession();
        ({ error } = await supabase.from('assessments').insert(row));
      }
      if (error) throw error;
      setSaveStatus('success');
      sessionStartTimeRef.current = Date.now();
    } catch (err) {
      console.error('Failed to log score to database:', err);
      setSaveStatus('error');
      toast.error(`Your result is shown, but saving it failed. Please sign out and sign in again, then press Save again. (${err.message || JSON.stringify(err)})`, { duration: 0 });
    } finally {
      setIsSaving(false);
    }
  };

  if (loadingAuth) {
    return (
      <div className="min-h-screen bg-canvas flex justify-center items-center">
        <Spinner message="Opening your practice space..." />
      </div>
    );
  }

  const firstName = (student?.full_name || '').trim().split(/\s+/)[0];
  const page =
    activeTab === 'today'
      ? { title: 'Today', description: firstName ? `${todayLabel()}. Good to see you, ${firstName}.` : `${todayLabel()}.` }
      : PAGE_INFO[activeTab] || PAGE_INFO.read_aloud;
  const isMode = !NOT_PRACTICE.includes(activeTab);
  const openTab = (key) => {
    setActiveTab(key);
    setSaveStatus('');
  };

  return (
    <SidebarShell
      groups={NAV_GROUPS}
      footerNote={({ rail }) => (
        <>
          <ClassSwitcher student={student} classes={classes} rail={rail} />
          <AIStatusRow apiBase={API_BASE} rail={rail} />
        </>
      )}
      activeKey={activeTab}
      onSelect={openTab}
      home="today"
      navLabel="Practice"
      account={{
        name: student?.full_name || 'Student',
        role: 'Student',
        changePasswordHref: portalPasswordUrl(`${window.location.origin}/practice`),
        onSignOut: handleSignOut,
      }}
      storageKey="hrefspeak-student-sidebar"
    >
      <div className="flex flex-col gap-5 md:gap-7">
        <PageHeader
          title={page.title}
          description={page.description}
          actions={
            isMode && (
              <Button
                variant="secondary"
                icon={History}
                loading={loadingLast}
                onClick={openLastSubmission}
                title="Listen to your latest recording for this mode and see its transcript, score and feedback"
              >
                My last submission
              </Button>
            )
          }
        />

        <StudentTestBanner studentId={student?.id} />

        {/* Tab Components */}
        <div key={activeTab} className="animate-fadeIn">
          {activeTab === 'today' && (
            <TodayTab student={student} modeIcons={MODE_ICONS} modeBlurbs={MODE_BLURBS} onOpen={openTab} />
          )}
          {activeTab === 'read_aloud' && (
            <ModeReadAloud
              studentName={student.full_name}
              apiBase={API_BASE}
              onSaveScore={handleSaveScore}
              isSaving={isSaving}
              saveStatus={saveStatus}
              customParagraphs={readAloudMaterials}
              getSessionSeconds={getSessionSeconds}
            />
          )}
          {activeTab === 'qa' && (
            <ModeQA
              studentName={student.full_name}
              apiBase={API_BASE}
              onSaveScore={handleSaveScore}
              isSaving={isSaving}
              saveStatus={saveStatus}
              customQuestions={qaMaterials}
              getSessionSeconds={getSessionSeconds}
            />
          )}
          {activeTab === 'conversation' && (
            <ModeConversation
              studentName={student.full_name}
              apiBase={API_BASE}
              onSaveScore={handleSaveScore}
              isSaving={isSaving}
              saveStatus={saveStatus}
              customGreetings={conversationMaterials}
              getSessionSeconds={getSessionSeconds}
            />
          )}
          {activeTab === 'debate' && (
            <ModeDebate
              studentName={student.full_name}
              apiBase={API_BASE}
              onSaveScore={handleSaveScore}
              isSaving={isSaving}
              saveStatus={saveStatus}
              customMotions={debateMaterials}
              getSessionSeconds={getSessionSeconds}
              timers={timers.debate}
            />
          )}
          {activeTab === 'mattering' && (
            <ModeMattering
              apiBase={API_BASE}
              onSaveScore={handleSaveScore}
              isSaving={isSaving}
              saveStatus={saveStatus}
              customIssues={matteringMaterials}
              getSessionSeconds={getSessionSeconds}
            />
          )}
          {activeTab === 'leaderboard' && (
            <Leaderboard student={student} />
          )}
        </div>
      </div>

      {lastSubmission && (
        <SubmissionReview
          assessment={lastSubmission.assessment}
          apiBase={API_BASE}
          heading="My last submission"
          emptyMessage={lastSubmission.message || 'You have no saved attempt in this mode yet. Finish one and it will appear here.'}
          onClose={() => setLastSubmission(null)}
        />
      )}
    </SidebarShell>
  );
}
export default PracticeArea;
