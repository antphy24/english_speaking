import React, { useMemo, useState } from 'react';
import { Users, Award, BookOpen, RefreshCw, FlaskConical, Activity, Shield, Sun } from 'lucide-react';
import { SidebarShell } from './UI/SidebarShell';
import { PageHeader } from './UI/PageHeader';
import { Button } from './UI/Button';
import { Select } from './UI/Field';
import { Alert } from './UI/Alert';
import Spinner from './UI/Spinner';
import { AIStatusRow } from './AIStatusBadge';
import { useTeacherData } from '../hooks/useTeacherData';
import { TodayTab } from './teacher/TodayTab';
import { TeachersTab } from './teacher/TeachersTab';
import { ClassesTab } from './teacher/ClassesTab';
import { MaterialsTab } from './teacher/MaterialsTab';
import { ScoresTab } from './teacher/ScoresTab';
import { ActivityTab } from './teacher/ActivityTab';
import { ResearchTab } from './research/ResearchTab';
import SubmissionReview from './UI/SubmissionReview';
import { supabaseTeacher } from '../utils/supabaseClient';
import { modeLabel } from '../utils/modes';
import { portalPasswordUrl } from '../utils/portal';
import { todayLabel } from '../utils/today';
import { teacherToday } from '../utils/teacherToday';
import { integrityLabel, isBrownScore } from './UI/ScoreCard';

const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:8000';

// Helper score structures (Renders accuracy and IELTS details from JSON payload)
const formatScoreDetails = (mode, scoreData) => {
  if (!scoreData) return <span className="text-ink-subtle tabular-nums text-xs">-</span>;
  
  if (mode === 'read_aloud') {
    return (
      <div className="flex flex-col">
        <span className="font-bold text-ink text-xs">{scoreData.accuracy_score ?? 0}% Accuracy</span>
        {scoreData.word_error_rate !== undefined && (
          <span className="text-xs text-ink-subtle">WER: {(scoreData.word_error_rate * 100).toFixed(0)}%</span>
        )}
      </div>
    );
  }

  if (mode === 'mattering') {
    return (
      <div className="flex flex-col">
        <span className="font-bold text-ink text-xs">{scoreData.speaker_score ?? '-'} Speaker Score</span>
        <span className="text-xs text-ink-subtle">{scoreData.band || 'Scale 69-81'}</span>
      </div>
    );
  }

  if (mode === 'debate') {
    const finalScore = scoreData.finalScore ?? scoreData.matter_score ?? 0;
    return (
      <div className="flex flex-col">
        <span className="font-bold text-ink text-xs">{Math.round(finalScore)}/100 Debate</span>
        {scoreData.matter_score !== undefined && (
          <span className="text-xs text-ink-subtle">
            Matter {scoreData.matter_score} · Manner {scoreData.manner_score} · Method {scoreData.method_score}
          </span>
        )}
      </div>
    );
  }

  if (isBrownScore(mode, scoreData)) {
    const flag = integrityLabel(scoreData.integrity);
    return (
      <div className="flex flex-col">
        <span className="font-bold text-ink text-xs">{Math.round(Number(scoreData.nilai) || 0)}/100 · {scoreData.total ?? '-'}/25</span>
        <span className="text-xs text-ink-subtle">{modeLabel(mode)}{scoreData.questions > 1 ? ` · ${scoreData.questions} questions` : ''}</span>
        {flag && (
          <span className="mt-1 inline-flex w-fit items-center px-1.5 py-0.5 rounded bg-warning-tint text-warning text-[11px] font-semibold" title="Open the attempt to see why">
            {flag}
          </span>
        )}
      </div>
    );
  }

  // QA and Conversation evaluation (0-100 scale)
  const subScores = mode === 'qa' 
    ? [scoreData.fluency, scoreData.lexical_resource, scoreData.grammatical_range, scoreData.pronunciation]
    : [scoreData.fluency_and_coherence, scoreData.lexical_resource, scoreData.grammatical_range, scoreData.pronunciation, scoreData.interactive_communication];
    
  const validScores = subScores.filter(s => s !== undefined && s !== null);
  if (validScores.length === 0) return <span className="text-ink-subtle tabular-nums text-xs">-</span>;
  
  const rawAvg = validScores.reduce((a, b) => a + b, 0) / validScores.length;
  const scoreOutOf100 = Math.round(rawAvg);
  
  return (
    <div className="flex flex-col">
      <span className="font-bold text-ink text-xs">{scoreOutOf100}/100 Score</span>
      <span className="text-xs text-ink-subtle">
        {modeLabel(mode)}
      </span>
    </div>
  );
};

export function TeacherDashboard({ initialTab = 'today' }) {
  const [activeTab, setActiveTab] = useState(initialTab);
  const [dateFilter, setDateFilter] = useState('30days');
  const [reviewRecord, setReviewRecord] = useState(null); // score row opened in the review panel
  const data = useTeacherData(dateFilter);

  const today = useMemo(
    () => teacherToday({
      classesList: data.classesList,
      allStudents: data.allStudents,
      allAssessments: data.allAssessments,
      activityData: data.activityData,
      schoolClasses: data.schoolClasses,
    }),
    [data.classesList, data.allStudents, data.allAssessments, data.activityData, data.schoolClasses],
  );

  if (data.loadingAuth) {
    return (
      <div className="min-h-screen bg-canvas flex justify-center items-center">
        <Spinner message="Signing you in..." />
      </div>
    );
  }

  const isAdmin = !!data.teacher?.is_admin;
  // The Teachers page is for admins; anyone else who lands on it (an old link) sees Today.
  const tab = activeTab === 'teachers' && !isAdmin ? 'today' : activeTab;

  const TAB_TITLES = {
    today: 'Today',
    classes: 'Classes and students',
    materials: 'Practice materials',
    scores: 'Results',
    activity: 'Activity',
    research: 'Research tests',
    teachers: 'Teachers',
  };

  const TAB_DESCRIPTIONS = {
    today: `${todayLabel()}.`,
    classes: 'Create classes, share class codes, and add students in bulk.',
    materials: 'Add your own paragraphs, questions, conversation topics, debate motions and mattering issues.',
    scores: 'Every saved attempt, with recordings, transcripts and feedback.',
    activity: 'Active practice time and idle time per student.',
    research: 'Pretest / posttest speaking tests: consent, one recording per question, AI scoring and blind human scorers.',
    teachers: 'Who can teach in HreFSpeak, and who is an admin.',
  };

  const flaggedCount = today.flagged.length;
  // Daily work first, then the classes and what they practise, then research.
  const NAV_GROUPS = [
    {
      items: [
        { key: 'today', icon: Sun, label: 'Today' },
        {
          key: 'scores',
          icon: Award,
          label: 'Results',
          count: flaggedCount,
          countLabel: `${flaggedCount} ${flaggedCount === 1 ? 'attempt' : 'attempts'} with an integrity flag this week`,
        },
        { key: 'activity', icon: Activity, label: 'Activity' },
      ],
    },
    {
      label: 'Classes',
      items: [
        { key: 'classes', icon: Users, label: 'Classes' },
        { key: 'materials', icon: BookOpen, label: 'Materials' },
      ],
    },
    { label: 'Research', items: [{ key: 'research', icon: FlaskConical, label: 'Research tests' }] },
  ];
  const FOOTER_ITEMS = isAdmin ? [{ key: 'teachers', icon: Shield, label: 'Teachers' }] : [];

  const usesDates = tab === 'scores' || tab === 'activity';
  const usesDashboardData = tab !== 'research' && tab !== 'teachers';

  return (
    <SidebarShell
      groups={NAV_GROUPS}
      footerItems={FOOTER_ITEMS}
      footerNote={({ rail }) => <AIStatusRow apiBase={API_BASE} rail={rail} />}
      activeKey={tab}
      onSelect={setActiveTab}
      home="today"
      navLabel="Teaching"
      account={{
        name: data.teacher?.full_name || 'Teacher',
        role: isAdmin ? 'Admin' : 'Teacher',
        changePasswordHref: portalPasswordUrl(`${window.location.origin}/teacher/dashboard`),
        onSignOut: data.handleSignOut,
      }}
      storageKey="hrefspeak-teacher-sidebar"
      maxWidth="max-w-7xl"
    >
      <div className="flex flex-col gap-5 md:gap-7">
        <PageHeader
          title={TAB_TITLES[tab]}
          description={TAB_DESCRIPTIONS[tab]}
          actions={
            usesDashboardData ? (
              <>
                {usesDates && (
                  <Select
                    value={dateFilter}
                    onChange={(e) => setDateFilter(e.target.value)}
                    aria-label="Time period"
                    className="w-44"
                  >
                    <option value="7days">Last 7 days</option>
                    <option value="30days">Last 30 days</option>
                    <option value="all">All time</option>
                  </Select>
                )}
                <Button
                  variant="secondary"
                  icon={RefreshCw}
                  onClick={data.loadDashboardData}
                  disabled={data.loadingData}
                  aria-label="Refresh"
                  title="Refresh"
                  className={data.loadingData ? '[&>svg]:animate-spin' : ''}
                />
              </>
            ) : null
          }
        />

        {data.actionError && <Alert tone="error" onClose={() => data.setActionError('')}>{data.actionError}</Alert>}
        {data.actionSuccess && <Alert tone="success" onClose={() => data.setActionSuccess('')}>{data.actionSuccess}</Alert>}

        {/* The Research tab loads its own data, so it never waits for the practice dashboard. */}
        {tab === 'research' ? (
          <div className="animate-fadeIn">
            <ResearchTab setActionError={data.setActionError} setActionSuccess={data.setActionSuccess} />
          </div>
        ) : tab === 'teachers' ? (
          <div className="animate-fadeIn">
            <TeachersTab />
          </div>
        ) : data.loadingData && data.classesList.length === 0 ? (
          <div className="py-20 flex justify-center">
            <Spinner message="Loading your classes..." />
          </div>
        ) : (
          <div className="animate-fadeIn">
            {tab === 'today' && (
              <TodayTab
                today={today}
                classesList={data.classesList}
                allAssessments={data.allAssessments}
                formatScoreDetails={formatScoreDetails}
                onOpen={setActiveTab}
                onReview={setReviewRecord}
              />
            )}

            {tab === 'classes' && (
              <ClassesTab
                classesList={data.classesList}
                selectedClass={data.selectedClass}
                setSelectedClass={data.setSelectedClass}
                allStudents={data.allStudents}
                newClassName={data.newClassName}
                setNewClassName={data.setNewClassName}
                newClassCode={data.newClassCode}
                setNewClassCode={data.setNewClassCode}
                newGradeLevel={data.newGradeLevel}
                setNewGradeLevel={data.setNewGradeLevel}
                handleCreateClass={data.handleCreateClass}
                bulkStudentsText={data.bulkStudentsText}
                setBulkStudentsText={data.setBulkStudentsText}
                handleBulkEnroll={data.handleBulkEnroll}
                handleUnenrollStudent={data.handleUnenrollStudent}
                importing={data.importing}
                importResults={data.importResults}
                setActionSuccess={data.setActionSuccess}
                setActionError={data.setActionError}
                setImportResults={data.setImportResults}
                handleUpdateClass={data.handleUpdateClass}
                schoolClasses={data.schoolClasses}
                handleLinkSchoolClass={data.handleLinkSchoolClass}
                handleDeleteClass={data.handleDeleteClass}
                handleUpdateStudent={data.handleUpdateStudent}
                handleResetStudentPassword={data.handleResetStudentPassword}
              />
            )}

            {tab === 'materials' && (
              <MaterialsTab
                teacher={data.teacher}
                classesList={data.classesList}
                selectedClassesMaterial={data.selectedClassesMaterial}
                setSelectedClassesMaterial={data.setSelectedClassesMaterial}
                materialCreationMode={data.materialCreationMode}
                setMaterialCreationMode={data.setMaterialCreationMode}
                globalGradeLevel={data.globalGradeLevel}
                setGlobalGradeLevel={data.setGlobalGradeLevel}
                materialMode={data.materialMode}
                setMaterialMode={data.setMaterialMode}
                materialTitle={data.materialTitle}
                setMaterialTitle={data.setMaterialTitle}
                materialContent={data.materialContent}
                setMaterialContent={data.setMaterialContent}
                materialTimers={data.materialTimers}
                setMaterialTimers={data.setMaterialTimers}
                handleCreateMaterial={data.handleCreateMaterial}
                customMaterials={data.customMaterials}
                handleUpdateMaterialGroup={data.handleUpdateMaterialGroup}
                handleDeleteMaterialGroup={data.handleDeleteMaterialGroup}
                setActionError={data.setActionError}
                setActionSuccess={data.setActionSuccess}
              />
            )}

            {tab === 'scores' && (
              <ScoresTab
                allAssessments={data.allAssessments}
                classesList={data.classesList}
                searchQuery={data.searchQuery}
                setSearchQuery={data.setSearchQuery}
                selectedClassFilter={data.selectedClassFilter}
                setSelectedClassFilter={data.setSelectedClassFilter}
                selectedModeFilter={data.selectedModeFilter}
                setSelectedModeFilter={data.setSelectedModeFilter}
                selectedMaterialFilter={data.selectedMaterialFilter}
                setSelectedMaterialFilter={data.setSelectedMaterialFilter}
                getFilteredAssessments={data.getFilteredAssessments}
                handleDownloadCSV={data.handleDownloadCSV}
                handleDownloadExcel={data.handleDownloadExcel}
                exporting={data.exporting}
                passMark={data.passMark}
                setPassMark={data.setPassMark}
                assessmentsCapped={data.assessmentsCapped}
                formatScoreDetails={formatScoreDetails}
                onReview={setReviewRecord}
                currentPage={data.currentPage}
                setCurrentPage={data.setCurrentPage}
                itemsPerPage={data.itemsPerPage}
              />
            )}

            {tab === 'activity' && (
              <ActivityTab
                classesList={data.classesList}
                allStudents={data.allStudents}
                activityData={data.activityData}
                selectedActivityClass={data.selectedActivityClass}
                setSelectedActivityClass={data.setSelectedActivityClass}
              />
            )}
          </div>
        )}
      </div>

      {reviewRecord && (
        <SubmissionReview
          assessment={reviewRecord}
          apiBase={API_BASE}
          authClient={supabaseTeacher}
          heading="Attempt review"
          studentName={reviewRecord.student?.full_name}
          onClose={() => setReviewRecord(null)}
        />
      )}
    </SidebarShell>
  );
}
export default TeacherDashboard;
