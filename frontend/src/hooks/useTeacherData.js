import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabaseTeacher as supabase } from '../utils/supabaseClient';
import { whoAmI, signOut } from '../utils/me';
import { useConfirm } from '../components/UI/ConfirmModal';
import { MATERIAL_TIMER_MODES, compactModeTimers } from '../utils/timerSettings';
import { portalLoginUrl } from '../utils/portal';

/** Friendlier message when the per-material timer column has not been added to the database yet. */
const timerColumnHint = (err) => (/timer_settings/.test(err?.message || '')
  ? 'Material times need a database update: run supabase/migrations/20261102_material_timers.sql in the Supabase SQL editor, then try again.'
  : '');

// The dashboard shows up to this many recent records; the Excel export always has everything.
const MAX_DASHBOARD_ASSESSMENTS = 5000;
const MAX_ACTIVITY_LOGS = 10000;
const PAGE_SIZE = 1000;

// Supabase returns at most 1000 rows per request, so read page by page.
async function fetchAllPages(buildQuery, maxRows) {
  const rows = [];
  for (let from = 0; from < maxRows; from += PAGE_SIZE) {
    const to = Math.min(from + PAGE_SIZE, maxRows) - 1;
    const { data, error } = await buildQuery().range(from, to);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < to - from + 1) return { rows, capped: false };
  }
  return { rows, capped: rows.length >= maxRows };
}

export function useTeacherData(dateFilter = '30days') {
  const navigate = useNavigate();
  const confirm = useConfirm();
  
  // Auth state
  const [teacher, setTeacher] = useState(null);
  const [loadingAuth, setLoadingAuth] = useState(true);
  
  // Data state
  const [classesList, setClassesList] = useState([]);
  const [selectedClass, setSelectedClass] = useState(null);
  const [allStudents, setAllStudents] = useState([]);
  const [allAssessments, setAllAssessments] = useState([]);
  const [customMaterials, setCustomMaterials] = useState([]);
  const [activityData, setActivityData] = useState([]);
  const [loadingData, setLoadingData] = useState(false);
  const [assessmentsCapped, setAssessmentsCapped] = useState(false);
  const [exporting, setExporting] = useState(false);
  // Pass mark for the colour-coded score matrix (remembered on this device)
  const [passMark, setPassMarkState] = useState(() => {
    try { return Number(localStorage.getItem('hrefspeak_pass_mark')) || 75; } catch { return 75; }
  });
  const setPassMark = (value) => {
    const n = Math.max(0, Math.min(100, Number(value) || 0));
    setPassMarkState(n);
    try { localStorage.setItem('hrefspeak_pass_mark', String(n)); } catch { /* ignore */ }
  };

  // Activity monitor state
  const [selectedActivityClass, setSelectedActivityClass] = useState('all');

  // Editing state
  const [editingMaterial, setEditingMaterial] = useState(null);

  // Forms state
  const [newClassName, setNewClassName] = useState('');
  const [newClassCode, setNewClassCode] = useState('');
  const [newGradeLevel, setNewGradeLevel] = useState('General');
  const [bulkStudentsText, setBulkStudentsText] = useState('');
  
  // Custom materials form state
  const [selectedClassesMaterial, setSelectedClassesMaterial] = useState([]);
  const [materialCreationMode, setMaterialCreationMode] = useState('class'); // 'class' or 'global'
  const [globalGradeLevel, setGlobalGradeLevel] = useState('General');
  const [materialMode, setMaterialMode] = useState('read_aloud');
  const [materialTitle, setMaterialTitle] = useState('');
  const [materialContent, setMaterialContent] = useState('');
  const [materialTimers, setMaterialTimers] = useState(null); // Q&A / Mattering times for this material (null = defaults)

  // Feedback states
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');
  const [importing, setImporting] = useState(false);
  const [importResults, setImportResults] = useState(null);

  // Filter and search state
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedClassFilter, setSelectedClassFilter] = useState('all');
  const [selectedModeFilter, setSelectedModeFilter] = useState('all');
  const [selectedMaterialFilter, setSelectedMaterialFilter] = useState('all');
  
  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  // Reset pagination on filter change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, selectedClassFilter, selectedModeFilter, selectedMaterialFilter]);

  // Verify auth session
  useEffect(() => {
    const checkAuth = async () => {
      setLoadingAuth(true);
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        navigate('/teacher/login');
        return;
      }
      
      // Shared HreF login: teacher access is the HreFSpeak role on the school list. The backend makes the
      // teacher's row on their first visit, so ask it before reading the row.
      let who = null;
      try {
        who = await whoAmI();
      } catch (err) {
        console.error('Could not check the teacher account:', err);
      }
      const { data: profile, error } = who && (who.role === 'teacher' || who.role === 'admin')
        ? await supabase.from('teachers').select('*').eq('id', user.id).single()
        : { data: null, error: null };

      if (error || !profile) {
        // Not a teacher (the login stays: other HreF apps use it). The sign-in page routes them.
        navigate('/teacher/login');
        return;
      }
      
      setTeacher(profile);
      setLoadingAuth(false);
    };
    checkAuth();
  }, [navigate]);

  // Load classes, students, assessment scores, and materials
  const loadDashboardData = useCallback(async () => {
    if (!teacher) return;
    setLoadingData(true);
    setActionError('');
    
    try {
      // 1. Fetch Classes
      const { data: classesData, error: classesErr } = await supabase
        .from('classes')
        .select('*')
        .eq('teacher_id', teacher.id)
        .order('created_at', { ascending: false });
        
      if (classesErr) throw classesErr;
      setClassesList(classesData);
      
      if (classesData.length > 0) {
        setSelectedClass(prev => prev || classesData[0]);
        setSelectedClassesMaterial(prev => prev.length > 0 ? prev : [classesData[0].id]);
      }

      // 2. Fetch Students in all classes
      if (classesData.length > 0) {
        const classIds = classesData.map(c => c.id);
        const { data: studentsData, error: studentsErr } = await supabase
          .from('students')
          .select('*, class:classes(class_name, class_code)')
          .in('class_id', classIds)
          .is('removed_at', null); // students removed from a class keep their data but are not listed
          
        if (studentsErr) throw studentsErr;
        setAllStudents(studentsData);

        // 3. Fetch Assessments for these students
        const studentIds = studentsData.map(s => s.id);
        
        let dateLimit = new Date();
        if (dateFilter === '7days') {
          dateLimit.setDate(dateLimit.getDate() - 7);
        } else if (dateFilter === '30days') {
          dateLimit.setDate(dateLimit.getDate() - 30);
        } else {
          dateLimit = null; // all time
        }

        if (studentIds.length > 0) {
          // Filter by class (short request) instead of listing every student ID, which
          // breaks with hundreds of students. The transcript column is left out to keep
          // the dashboard light; it is included in the Excel export.
          const { rows: assessmentsData, capped } = await fetchAllPages(() => {
            let q = supabase
              .from('assessments')
              .select('id, student_id, mode, score, feedback, created_at, duration_seconds, students!inner(full_name, school_id, class_id, removed_at, class:classes(class_name))')
              .in('students.class_id', classIds)
              .is('students.removed_at', null)
              .order('created_at', { ascending: false });
            if (dateLimit) q = q.gte('created_at', dateLimit.toISOString());
            return q;
          }, MAX_DASHBOARD_ASSESSMENTS);
          setAllAssessments(assessmentsData.map(({ students, ...rest }) => ({ ...rest, student: students })));
          setAssessmentsCapped(capped);
        } else {
          setAllAssessments([]);
          setAssessmentsCapped(false);
        }

        // 4. Fetch Custom Materials
        // Load materials for classes + if admin, all global materials (where class_id is null)
        let materialQuery = supabase
          .from('custom_materials')
          .select('*, class:classes(class_name)')
          .order('created_at', { ascending: false });
        
        if (teacher.is_admin) {
          // Admin sees everything assigned to their classes AND global materials
          const idString = classIds.join(',');
          materialQuery = materialQuery.or(`class_id.in.(${idString}),class_id.is.null`);
        } else {
          // Regular teachers only see their own classes materials
          materialQuery = materialQuery.in('class_id', classIds);
        }

        const { data: materialsData, error: materialsErr } = await materialQuery;
          
        if (materialsErr) throw materialsErr;
        setCustomMaterials(materialsData || []);

        // 5. Fetch Activity Logs
        if (studentIds.length > 0) {
          const { rows: activityLogsData } = await fetchAllPages(() => {
            let q = supabase
              .from('activity_logs')
              .select('*')
              .in('class_id', classIds)
              .order('created_at', { ascending: false });
            if (dateLimit) q = q.gte('created_at', dateLimit.toISOString());
            return q;
          }, MAX_ACTIVITY_LOGS);
          setActivityData(activityLogsData || []);
        } else {
          setActivityData([]);
        }

      } else {
        setAllStudents([]);
        setAllAssessments([]);
        setCustomMaterials([]);
        setActivityData([]);
      }
    } catch (err) {
      console.error('Failed to load dashboard data:', err);
      setActionError('Could not sync with database.');
    } finally {
      setLoadingData(false);
    }
  }, [teacher, dateFilter]);

  useEffect(() => {
    if (!loadingAuth && teacher) {
      loadDashboardData();
    }
  }, [loadingAuth, teacher, loadDashboardData]);

  const handleSignOut = async () => {
    const confirmed = await confirm({
      title: 'Log Out',
      message: 'Are you sure you want to log out from the teacher portal?',
      confirmLabel: 'Log Out',
      variant: 'logout',
    });
    if (confirmed) {
      await signOut();
      // Logged out of every HreF app in this browser: the portal's login.
      window.location.assign(portalLoginUrl());
    }
  };

  // Create a new class
  const handleCreateClass = async (e) => {
    e.preventDefault();
    if (!newClassName.trim() || !newClassCode.trim()) return;
    
    setActionError('');
    setActionSuccess('');
    
    try {
      const { data, error } = await supabase
        .from('classes')
        .insert({
          teacher_id: teacher.id,
          class_name: newClassName.trim(),
          class_code: newClassCode.trim(),
          grade_level: newGradeLevel
        })
        .select()
        .single();
        
      if (error) throw error;
      
      setActionSuccess(`Class "${newClassName.trim()}" created successfully! Code: ${newClassCode.trim()} (${newGradeLevel})`);
      setNewClassName('');
      setNewClassCode('');
      setNewGradeLevel('General');
      setClassesList(prev => [data, ...prev]);
      setSelectedClass(prev => prev || data);
      setSelectedClassesMaterial(prev => prev.length > 0 ? prev : [data.id]);
    } catch (err) {
      console.error('Create class failed:', err);
      setActionError(err.message || 'Failed to create class. Code collision? Try again.');
    }
  };

  // School classes from the Portal's class list (for linking a Speak class to one).
  const [schoolClasses, setSchoolClasses] = useState([]);
  useEffect(() => {
    if (!teacher) return;
    supabase.schema('core').rpc('class_list').then(({ data, error }) => {
      if (!error) setSchoolClasses((data || []).filter(c => c.status === 'active'));
    });
  }, [teacher]);

  // Link a class to a school class (null: unlink). A linked class's students follow the school class.
  const handleLinkSchoolClass = async (classId, schoolClassId) => {
    setActionError('');
    setActionSuccess('');
    const { error } = await supabase.rpc('link_school_class', { p_class: classId, p_school_class: schoolClassId });
    if (error) {
      setActionError(/link_school_class/.test(error.message || '')
        ? 'Linking needs a one-time database update first: run supabase/href-school/speak_school_classes.sql in the Supabase SQL Editor.'
        : error.message || 'Could not link the class.');
      return;
    }
    const update = { school_class_id: schoolClassId };
    setClassesList(prev => prev.map(c => c.id === classId ? { ...c, ...update } : c));
    if (selectedClass?.id === classId) setSelectedClass(prev => ({ ...prev, ...update }));
    const name = schoolClasses.find(c => c.id === schoolClassId)?.name;
    setActionSuccess(name ? `Linked to ${name}. The student list now follows that class.` : 'Unlinked. The students stay as they are.');
    loadDashboardData();
  };

  // Update a class
  const handleUpdateClass = async (classId, updates) => {
    setActionError('');
    setActionSuccess('');
    
    try {
      const { data, error } = await supabase
        .from('classes')
        .update(updates)
        .eq('id', classId)
        .select()
        .single();
        
      if (error) throw error;
      
      setActionSuccess('timer_settings' in updates ? 'Timers saved. Students get them the next time they open Debate or Mattering.' : 'Class updated successfully!');
      setClassesList(prev => prev.map(c => c.id === classId ? { ...c, ...updates } : c));
      if (selectedClass?.id === classId) setSelectedClass(prev => ({ ...prev, ...updates }));
    } catch (err) {
      console.error('Update class failed:', err);
      if ('timer_settings' in updates && /timer_settings/.test(err.message || '')) {
        setActionError('Timer settings need a one-time database update first: run supabase/migrations/20261016_class_timer_settings.sql in the Supabase SQL Editor, then try again.');
      } else {
        setActionError(err.message || 'Failed to update class.');
      }
    }
  };

  // Delete a class
  const handleDeleteClass = async (classId, className) => {
    const confirmed = await confirm({
      title: 'Delete Class',
      message: `Delete class "${className}" and its student accounts? This only works for a class where nobody has results yet; a class with results is refused (remove students one by one instead, which keeps their data).`,
      confirmLabel: 'Delete Class',
      variant: 'danger',
    });
    if (!confirmed) return;

    setActionError('');
    setActionSuccess('');
    
    const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:8000';
    
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const sessionToken = session?.access_token;
      
      if (!sessionToken) throw new Error('Teacher session expired. Please log in again.');

      const response = await fetch(`${API_BASE}/teacher/delete-class`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${sessionToken}`
        },
        body: JSON.stringify({ classId })
      });

      if (!response.ok) {
        const errText = await response.text();
        let errMsg = 'Failed to delete class.';
        try {
          const parsed = JSON.parse(errText);
          errMsg = parsed.detail || errMsg;
        } catch (_) {}
        throw new Error(errMsg);
      }

      setActionSuccess(`Class "${className}" deleted successfully.`);
      const deletedStudentIds = allStudents.filter(s => s.class_id === classId).map(s => s.id);
      setClassesList(prev => prev.filter(c => c.id !== classId));
      if (selectedClass?.id === classId) setSelectedClass(null);
      setSelectedClassesMaterial(prev => prev.filter(id => id !== classId));
      // Remove associated students and assessments from state
      setAllStudents(prev => prev.filter(s => s.class_id !== classId));
      setAllAssessments(prev => prev.filter(a => !deletedStudentIds.includes(a.student_id)));
      setActivityData(prev => prev.filter(a => a.class_id !== classId));
    } catch (err) {
      console.error('Delete class failed:', err);
      setActionError(err.message || 'Failed to delete class.');
    }
  };

  // Bulk enrollment of students
  const handleBulkEnroll = async (e) => {
    e.preventDefault();
    if (!selectedClass) {
      setActionError('Please select a class first.');
      return;
    }
    if (!bulkStudentsText.trim()) {
      setActionError('Pasted list cannot be empty.');
      return;
    }
    
    setImporting(true);
    setActionError('');
    setActionSuccess('');
    setImportResults(null);

    const lines = bulkStudentsText.split('\n');
    const studentsToImport = [];
    
    for (let line of lines) {
      line = line.trim();
      if (!line) continue;
      
      const parts = line.split(',');
      if (parts.length < 2) {
        setActionError(`Format error: Line "${line}" must be "Name,SchoolID"`);
        setImporting(false);
        return;
      }
      
      const fullName = parts[0].trim();
      const schoolId = parts[1].trim();
      
      if (!fullName || !schoolId) {
        setActionError(`Format error: Name or School ID is missing on line "${line}"`);
        setImporting(false);
        return;
      }
      
      studentsToImport.push({ fullName, schoolId });
    }

    if (studentsToImport.length === 0) {
      setActionError('No valid students to import.');
      setImporting(false);
      return;
    }

    const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:8000';
    
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const sessionToken = session?.access_token;
      
      if (!sessionToken) {
        throw new Error('Teacher session expired. Please log in again.');
      }
      
      const response = await fetch(`${API_BASE}/teacher/bulk-enroll`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${sessionToken}`
        },
        body: JSON.stringify({
          classId: selectedClass.id,
          classCode: selectedClass.class_code,
          students: studentsToImport
        })
      });
      
      if (!response.ok) {
        const errText = await response.text();
        let errMsg = 'Failed to enroll students via backend.';
        try {
          const parsed = JSON.parse(errText);
          errMsg = parsed.detail || errMsg;
        } catch (_) {}
        throw new Error(errMsg);
      }
      
      const result = await response.json();
      setImportResults({
        successCount: result.successCount,
        failures: result.failures,
        // First passwords of the logins made now (random, shown once). Students who already had a login keep theirs.
        newLogins: (result.successes || []).filter((s) => s.password && !s.existingLogin),
      });
      setBulkStudentsText('');
      loadDashboardData();
    } catch (err) {
      console.error('Bulk enrollment failed:', err);
      setActionError(err.message || 'Failed to complete student enrollment.');
    } finally {
      setImporting(false);
    }
  };

  // Unenroll a single student from a class
  const handleUnenrollStudent = async (studentId, studentName, classId) => {
    const confirmed = await confirm({
      title: 'Unenroll Student',
      message: `Remove "${studentName}" from this class? Their login is switched off and they leave the class list. Their results and recordings are kept, and adding the same School ID to this class again brings the account back.`,
      confirmLabel: 'Remove Student',
      variant: 'danger',
    });
    if (!confirmed) return;

    setActionError('');
    setActionSuccess('');

    const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:8000';

    try {
      const { data: { session } } = await supabase.auth.getSession();
      const sessionToken = session?.access_token;

      if (!sessionToken) {
        throw new Error('Teacher session expired. Please log in again.');
      }

      const response = await fetch(`${API_BASE}/teacher/unenroll-student`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${sessionToken}`
        },
        body: JSON.stringify({ studentId, classId })
      });

      if (!response.ok) {
        const errText = await response.text();
        let errMsg = 'Failed to unenroll student.';
        try {
          const parsed = JSON.parse(errText);
          errMsg = parsed.detail || errMsg;
        } catch (_) {}
        throw new Error(errMsg);
      }

      // Remove student from local state immediately
      setAllStudents(prev => prev.filter(s => s.id !== studentId));
      setAllAssessments(prev => prev.filter(a => a.student_id !== studentId));
      setActivityData(prev => prev.filter(a => a.student_id !== studentId));
      setActionSuccess(`"${studentName}" has been removed from the class. Their results are kept.`);
    } catch (err) {
      console.error('Unenroll failed:', err);
      setActionError(err.message || 'Failed to unenroll student.');
    }
  };

  // Update a student
  const handleUpdateStudent = async (studentId, updates) => {
    setActionError('');
    setActionSuccess('');
    
    try {
      const { data, error } = await supabase
        .from('students')
        .update(updates)
        .eq('id', studentId)
        .select()
        .single();
        
      if (error) throw error;
      
      setActionSuccess('Student updated successfully!');
      setAllStudents(prev => prev.map(s => s.id === studentId ? { ...s, ...updates } : s));
      // Optionally update assessments display if needed, but it's tricky with nested fields. Better to just let loadDashboardData catch it on next refresh or just update the main list.
    } catch (err) {
      console.error('Update student failed:', err);
      setActionError(err.message || 'Failed to update student.');
    }
  };

  // Passwords are reset in the Portal (href.institute → Manage people): one login for every HreF app.
  // eslint-disable-next-line no-unused-vars
  const handleResetStudentPassword = async (studentId, schoolId, studentName, classId) => {
    setActionError('');
    setActionSuccess('');
    window.open(`https://href.institute/admin/people?q=${encodeURIComponent(schoolId || studentName)}`, '_blank', 'noopener');
    setActionSuccess(`Passwords are reset in the Portal, because the login is shared by every HreF app. "${studentName}" was opened in Manage people (Portal admins only).`);
  };

  // Custom materials creation
  const handleCreateMaterial = async (e) => {
    e.preventDefault();
    if (materialCreationMode === 'class' && selectedClassesMaterial.length === 0) {
      setActionError('Please select at least one class.');
      return;
    }
    if (!materialContent.trim()) {
      setActionError('Content cannot be empty.');
      return;
    }

    const titleVal = materialMode === 'conversation' ? 'AI Tutor Conversation Greeting' : materialTitle.trim();
    if (!titleVal) {
      setActionError('Please enter a title.');
      return;
    }

    setActionError('');
    setActionSuccess('');

    const isGlobal = teacher?.is_admin && materialCreationMode === 'global';
    // Q&A and Mattering materials carry their own times (null = the standard times).
    const timerFields = MATERIAL_TIMER_MODES.includes(materialMode)
      ? { timer_settings: compactModeTimers(materialMode, materialTimers) }
      : {};

    try {
      let insertData = [];
      if (isGlobal) {
        insertData.push({
          class_id: null,
          grade_level: globalGradeLevel,
          mode: materialMode,
          title: titleVal,
          content: materialContent.trim(),
          ...timerFields,
        });
      } else {
        insertData = selectedClassesMaterial.map(classId => ({
          class_id: classId,
          grade_level: classesList.find(c => c.id === classId)?.grade_level || 'General',
          mode: materialMode,
          title: titleVal,
          content: materialContent.trim(),
          ...timerFields,
        }));
      }

      const { data, error } = await supabase
        .from('custom_materials')
        .insert(insertData)
        .select('*, class:classes(class_name)');

      if (error) throw error;

      if (isGlobal) {
        setActionSuccess(`Global default material added successfully for grade "${globalGradeLevel}"!`);
      } else {
        setActionSuccess(`Custom material assigned to ${selectedClassesMaterial.length} class(es) successfully!`);
      }
      setMaterialTitle('');
      setMaterialContent('');
      setMaterialTimers(null);
      setCustomMaterials(prev => [...data, ...prev]);
    } catch (err) {
      console.error('Failed to create material:', err);
      setActionError(timerColumnHint(err) || err.message || 'Failed to create material.');
    }
  };

  // Update a custom material group
  const handleUpdateMaterialGroup = async (groupMaterials, updates, newClassIds) => {
    setActionError('');
    setActionSuccess('');
    
    try {
      // 1. Update existing materials (title & content)
      const existingIds = groupMaterials.map(m => m.id);
      
      let updatedData = [];
      if (existingIds.length > 0) {
        const { data, error } = await supabase
          .from('custom_materials')
          .update(updates)
          .in('id', existingIds)
          .select('*, class:classes(class_name)');
        
        if (error) throw error;
        updatedData = data || [];
      }
      
      // If global, we're done (global materials don't have newClassIds assigned).
      // If class, we handle adds/removes
      let newInsertedData = [];
      let deletedIds = [];
      
      if (!groupMaterials[0]?.isGlobal && newClassIds) {
        const currentClassIds = groupMaterials.map(m => m.class_id);
        const toAdd = newClassIds.filter(id => !currentClassIds.includes(id));
        const toRemove = currentClassIds.filter(id => !newClassIds.includes(id));
        
        // Remove unassigned classes
        if (toRemove.length > 0) {
          const materialIdsToRemove = groupMaterials.filter(m => toRemove.includes(m.class_id)).map(m => m.id);
          const { error: deleteErr } = await supabase
            .from('custom_materials')
            .delete()
            .in('id', materialIdsToRemove);
          if (deleteErr) throw deleteErr;
          deletedIds = materialIdsToRemove;
        }
        
        // Add newly assigned classes
        if (toAdd.length > 0) {
          const insertData = toAdd.map(classId => ({
            class_id: classId,
            grade_level: classesList.find(c => c.id === classId)?.grade_level || 'General',
            mode: groupMaterials[0].mode,
            title: updates.title,
            content: updates.content,
            ...('timer_settings' in updates ? { timer_settings: updates.timer_settings } : {}),
          }));
          
          const { data: inserted, error: insertErr } = await supabase
            .from('custom_materials')
            .insert(insertData)
            .select('*, class:classes(class_name)');
            
          if (insertErr) throw insertErr;
          newInsertedData = inserted || [];
        }
      }
      
      setActionSuccess('Material group updated successfully!');
      
      // Update local state
      setCustomMaterials(prev => {
        let next = [...prev];
        // Remove deleted
        if (deletedIds.length > 0) {
          next = next.filter(m => !deletedIds.includes(m.id));
        }
        // Update existing
        if (updatedData.length > 0) {
          const updateMap = new Map(updatedData.map(m => [m.id, m]));
          next = next.map(m => updateMap.has(m.id) ? updateMap.get(m.id) : m);
        }
        // Add new
        if (newInsertedData.length > 0) {
          next = [...newInsertedData, ...next];
        }
        return next;
      });
      
      setEditingMaterial(null);
      setMaterialTitle('');
      setMaterialContent('');
    } catch (err) {
      console.error('Update material failed:', err);
      setActionError(timerColumnHint(err) || err.message || 'Failed to update material.');
    }
  };

  // Custom materials deletion
  const handleDeleteMaterialGroup = async (materialIds) => {
    const confirmed = await confirm({
      title: 'Delete Material',
      message: 'Are you sure you want to delete this custom material from all assigned classes? This action cannot be undone.',
      confirmLabel: 'Delete',
      variant: 'danger',
    });
    if (!confirmed) return;

    setActionError('');
    setActionSuccess('');

    try {
      const { error } = await supabase
        .from('custom_materials')
        .delete()
        .in('id', materialIds);

      if (error) throw error;

      setActionSuccess('Material deleted successfully from all classes.');
      setCustomMaterials(prev => prev.filter(m => !materialIds.includes(m.id)));
    } catch (err) {
      console.error('Failed to delete material:', err);
      setActionError(err.message || 'Failed to delete material.');
    }
  };

  // Filter scores based on queries
  const getFilteredAssessments = useCallback(() => {
    return allAssessments.filter(item => {
      const matchSearch = item.student?.full_name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
                          item.student?.school_id?.toLowerCase().includes(searchQuery.toLowerCase());
      
      const matchClass = selectedClassFilter === 'all' || item.student?.class?.class_name === selectedClassFilter;
      const matchMode = selectedModeFilter === 'all' || item.mode === selectedModeFilter;
      
      const materialTitle = item.feedback?.material_title || item.feedback?.motion || 'Default Material';
      const matchMaterial = selectedMaterialFilter === 'all' || materialTitle === selectedMaterialFilter;
      
      return matchSearch && matchClass && matchMode && matchMaterial;
    });
  }, [allAssessments, searchQuery, selectedClassFilter, selectedModeFilter, selectedMaterialFilter]);

  // Export to Excel: built on the server so it contains ALL matching records
  // (not only the ones loaded on screen), with a per-student summary sheet.
  // layout: 'detailed' (summary + all attempts) or 'matrix' (students x materials, colour-coded)
  const handleDownloadExcel = useCallback(async (layout = 'detailed') => {
    setExporting(true);
    setActionError('');
    const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:8000';
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error('Teacher session expired. Please log in again.');

      const params = new URLSearchParams();
      const cls = classesList.find(c => c.class_name === selectedClassFilter);
      if (cls) params.set('class_id', cls.id);
      if (selectedModeFilter !== 'all') params.set('mode', selectedModeFilter);
      if (selectedMaterialFilter !== 'all') params.set('material', selectedMaterialFilter);
      if (dateFilter === '7days') params.set('days', '7');
      if (dateFilter === '30days') params.set('days', '30');
      if (searchQuery.trim()) params.set('search', searchQuery.trim());
      params.set('tz', String(new Date().getTimezoneOffset()));
      if (layout === 'matrix') {
        params.set('layout', 'matrix');
        params.set('threshold', String(passMark));
      }

      const response = await fetch(`${API_BASE}/teacher/export?${params.toString()}`, {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      if (!response.ok) {
        let msg = 'Export failed. Please try again.';
        try { msg = (await response.json()).detail || msg; } catch (_) {}
        throw new Error(msg);
      }
      const blob = await response.blob();
      const parts = [layout === 'matrix' ? 'hrefspeak_score_matrix' : 'hrefspeak_scores'];
      if (cls) parts.push(cls.class_name.replace(/[^\w-]+/g, '_'));
      if (selectedModeFilter !== 'all') parts.push(selectedModeFilter);
      parts.push(new Date().toISOString().slice(0, 10));
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${parts.join('_')}.xlsx`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Excel export failed:', err);
      setActionError(err.message || 'Export failed.');
    } finally {
      setExporting(false);
    }
  }, [classesList, selectedClassFilter, selectedModeFilter, selectedMaterialFilter, dateFilter, searchQuery, passMark]);

  // Quick CSV of the records loaded on screen (fallback; the Excel export is complete).
  const handleDownloadCSV = useCallback(() => {
    const records = getFilteredAssessments();
    if (records.length === 0) {
      alert('No records found matching filters to download.');
      return;
    }

    const headers = ["Student Name", "School ID", "Class Name", "Date/Time", "Mode", "Material", "Score (0-100)", "Feedback"];
    const escapeCSV = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const pad = (n) => String(n).padStart(2, '0');
    const fmtDate = (iso) => {
      const d = new Date(iso);
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    };

    const rows = records.map(record => [
      escapeCSV(record.student?.full_name),
      escapeCSV(record.student?.school_id),
      escapeCSV(record.student?.class?.class_name),
      escapeCSV(fmtDate(record.created_at)),
      escapeCSV(record.mode),
      escapeCSV(record.feedback?.material_title || record.feedback?.motion || 'Default Material'),
      Math.round(record.score),
      escapeCSV(record.feedback?.feedback || record.feedback?.overall_feedback || ''),
    ]);

    // BOM so Excel reads names/feedback as UTF-8. (For Excel, prefer the .xlsx export:
    // it opens correctly regardless of regional settings.)
    const csvContent = '\uFEFF' + [headers.join(","), ...rows.map(e => e.join(","))].join("\r\n");

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `assessment_records_${new Date().toISOString().slice(0,10)}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, [getFilteredAssessments]);

  return {
    // Auth
    teacher,
    loadingAuth,
    handleSignOut,
    
    // Data
    classesList,
    selectedClass,
    setSelectedClass,
    allStudents,
    allAssessments,
    customMaterials,
    activityData,
    loadingData,
    loadDashboardData,
    
    // Activity Monitor
    selectedActivityClass,
    setSelectedActivityClass,
    
    // Forms
    newClassName,
    setNewClassName,
    newClassCode,
    setNewClassCode,
    newGradeLevel,
    setNewGradeLevel,
    bulkStudentsText,
    setBulkStudentsText,
    selectedClassesMaterial,
    setSelectedClassesMaterial,
    materialCreationMode,
    setMaterialCreationMode,
    globalGradeLevel,
    setGlobalGradeLevel,
    materialMode,
    setMaterialMode,
    materialTitle,
    setMaterialTitle,
    materialContent,
    setMaterialContent,
    materialTimers,
    setMaterialTimers,
    editingMaterial,
    setEditingMaterial,
    
    // Feedback
    actionError,
    setActionError,
    actionSuccess,
    setActionSuccess,
    importing,
    importResults,
    setImportResults,
    
    // Filters & Pagination
    searchQuery,
    setSearchQuery,
    selectedClassFilter,
    setSelectedClassFilter,
    selectedModeFilter,
    setSelectedModeFilter,
    selectedMaterialFilter,
    setSelectedMaterialFilter,
    currentPage,
    setCurrentPage,
    itemsPerPage,
    
    // Actions
    handleCreateClass,
    handleUpdateClass,
    schoolClasses,
    handleLinkSchoolClass,
    handleDeleteClass,
    handleBulkEnroll,
    handleUnenrollStudent,
    handleUpdateStudent,
    handleResetStudentPassword,
    handleCreateMaterial,
    handleUpdateMaterialGroup,
    handleDeleteMaterialGroup,
    getFilteredAssessments,
    handleDownloadCSV,
    handleDownloadExcel,
    exporting,
    passMark,
    setPassMark,
    assessmentsCapped,
  };
}
