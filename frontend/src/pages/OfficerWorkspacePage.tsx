import React, { useEffect, useState, useCallback, useRef } from 'react';
import { ClipboardCheck, Plus, MessageSquarePlus, Clock, CheckCircle2, UserCheck, Upload } from 'lucide-react';
import { api, getApiErrorMessage } from '../services/api';
import { useDataMode } from '../contexts/DataModeContext';
import { DrainAsset, InspectionTaskItem, TaskStatus } from '../types';
import { PageHeader, LoadingState, ErrorBanner, EmptyState } from '../components/common/StateBlocks';
import { ProvenanceBadge, SeverityBadge, StatusBadge } from '../components/common/Badges';

const NEXT_STATUSES: Record<TaskStatus, TaskStatus[]> = {
  OPEN: ['ASSIGNED', 'IN_PROGRESS', 'CLOSED'],
  ASSIGNED: ['IN_PROGRESS', 'OPEN', 'CLOSED'],
  IN_PROGRESS: ['FIELD_VERIFIED', 'RESOLVED', 'ASSIGNED'],
  FIELD_VERIFIED: ['RESOLVED', 'IN_PROGRESS', 'CLOSED'],
  RESOLVED: ['CLOSED', 'IN_PROGRESS'],
  CLOSED: ['OPEN'],
};

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const ALLOWED_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export function OfficerWorkspacePage() {
  const { dataMode, globalSearch } = useDataMode();
  const [tasks, setTasks] = useState<InspectionTaskItem[]>([]);
  const [drains, setDrains] = useState<DrainAsset[]>([]);
  const [officers, setOfficers] = useState<any[]>([]);
  const [selectedTask, setSelectedTask] = useState<InspectionTaskItem | null>(null);
  const selectedTaskIdRef = useRef<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [transitioning, setTransitioning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    selectedTaskIdRef.current = selectedTask?._id || null;
  }, [selectedTask]);

  // Create task form toggle
  const [showCreate, setShowCreate] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newPriority, setNewPriority] = useState<'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'>('HIGH');
  const [newDrain, setNewDrain] = useState('');
  const [newOfficer, setNewOfficer] = useState('');

  // Task update inputs
  const [fieldNote, setFieldNote] = useState('');
  const [resolutionRemarks, setResolutionRemarks] = useState('');

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [taskRes, drainRes, userRes] = await Promise.all([
        api.get('/tasks', { params: { dataMode, status: statusFilter } }),
        api.get('/drains', { params: { dataMode } }),
        api.get('/users').catch(() => ({ data: { data: [] } })),
      ]);
      const list: InspectionTaskItem[] = taskRes.data.data || [];
      setTasks(list);
      setDrains(drainRes.data.data || []);
      setOfficers(
        (userRes.data.data || []).filter((u: any) =>
          ['FIELD_OFFICER', 'MUNICIPAL_ADMIN', 'TECHNICAL_OPERATOR'].includes(u.role)
        )
      );
      const activeId = selectedTaskIdRef.current;
      if (activeId) {
        const refreshed = list.find((t) => t._id === activeId) || list[0] || null;
        setSelectedTask(refreshed);
      } else {
        setSelectedTask(list[0] || null);
      }
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to load Officer Workspace tasks.'));
    } finally {
      setLoading(false);
    }
  }, [dataMode, statusFilter]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await api.post('/tasks', {
        title: newTitle,
        description: newDesc,
        priority: newPriority,
        drainCode: newDrain || undefined,
        assignedOfficerRef: newOfficer || undefined,
      });
      setShowCreate(false);
      setNewTitle('');
      setNewDesc('');
      selectedTaskIdRef.current = res.data.data._id;
      await loadWorkspace();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to create inspection task.'));
    }
  };

  const handleTransition = async (taskId: string, nextStatus: TaskStatus) => {
    setError(null);
    setTransitioning(true);
    try {
      const res = await api.patch(`/tasks/${taskId}/status`, {
        status: nextStatus,
        reason: `Transitioned to ${nextStatus} from Officer Workspace`,
        resolutionRemarks:
          nextStatus === 'RESOLVED' || nextStatus === 'CLOSED' ? resolutionRemarks || undefined : undefined,
      });
      setSelectedTask(res.data.data);
      setResolutionRemarks('');
      await loadWorkspace();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Status transition failed.'));
    } finally {
      setTransitioning(false);
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTask || !fieldNote.trim()) return;
    try {
      await api.post(`/tasks/${selectedTask._id}/notes`, { note: fieldNote.trim() });
      setFieldNote('');
      await loadWorkspace();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to add field note.'));
    }
  };

  const handleUploadEvidence = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedTask) return;
    if (!ALLOWED_PHOTO_TYPES.includes(file.type)) {
      setError('Unsupported file format. Only JPEG, PNG, and WEBP images are permitted.');
      e.target.value = '';
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      setError('Verification photo exceeds 5 MB maximum upload limit.');
      e.target.value = '';
      return;
    }
    const fd = new FormData();
    fd.append('photo', file);
    try {
      await api.post(`/tasks/${selectedTask._id}/evidence`, fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      e.target.value = '';
      await loadWorkspace();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to attach verification photo.'));
    }
  };

  const filteredTasks = tasks.filter((t) => {
    if (!globalSearch.trim()) return true;
    const q = globalSearch.toLowerCase();
    return (
      t.taskId.toLowerCase().includes(q) ||
      t.title.toLowerCase().includes(q) ||
      (t.drainCode || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Municipal Officer Workspace"
        subtitle="Dispatch field inspections, attach verification evidence, and maintain an auditable resolution trail."
        actions={
          <>
            <select
              aria-label="Filter tasks by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="dc-input w-auto py-1.5 text-xs"
            >
              <option value="ALL">All Statuses</option>
              <option value="OPEN">Open</option>
              <option value="ASSIGNED">Assigned</option>
              <option value="IN_PROGRESS">In Progress</option>
              <option value="FIELD_VERIFIED">Field Verified</option>
              <option value="RESOLVED">Resolved</option>
              <option value="CLOSED">Closed</option>
            </select>
            <button onClick={() => setShowCreate((v) => !v)} className="dc-btn-primary py-1.5 px-3 text-xs">
              <Plus className="h-3.5 w-3.5" /> Create Inspection Task
            </button>
          </>
        }
      />

      {error && <ErrorBanner message={error} onRetry={loadWorkspace} />}

      {showCreate && (
        <form onSubmit={handleCreateTask} className="dc-card p-5 space-y-4 border-[#1769AA]/40">
          <h2 className="text-sm font-bold text-[#102A43]">New Field Inspection Task</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="sm:col-span-2">
              <label className="dc-label" htmlFor="new-task-title">Task Title</label>
              <input
                id="new-task-title"
                required
                minLength={4}
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="e.g., Inspect East Culvert Grate & Downstream Chamber"
                className="dc-input"
              />
            </div>
            <div>
              <label className="dc-label" htmlFor="new-task-priority">Priority</label>
              <select
                id="new-task-priority"
                value={newPriority}
                onChange={(e) => setNewPriority(e.target.value as any)}
                className="dc-input"
              >
                <option value="CRITICAL">Critical</option>
                <option value="HIGH">High</option>
                <option value="MEDIUM">Medium</option>
                <option value="LOW">Low</option>
              </select>
            </div>
            <div>
              <label className="dc-label" htmlFor="new-task-drain">Drain Location</label>
              <select id="new-task-drain" value={newDrain} onChange={(e) => setNewDrain(e.target.value)} className="dc-input">
                <option value="">-- Select Drain --</option>
                {drains.map((d) => (
                  <option key={d.drainId} value={d.drainId}>
                    {d.drainId} — {d.zone}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-3">
              <label className="dc-label" htmlFor="new-task-desc">Inspection Instructions</label>
              <input
                id="new-task-desc"
                required
                minLength={8}
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Specify sensor anomaly, safety precautions, and verification deliverables..."
                className="dc-input"
              />
            </div>
            <div>
              <label className="dc-label" htmlFor="new-task-officer">Assign Officer</label>
              <select id="new-task-officer" value={newOfficer} onChange={(e) => setNewOfficer(e.target.value)} className="dc-input">
                <option value="">Unassigned (OPEN)</option>
                {officers.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name} ({o.role.replace(/_/g, ' ')})
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex gap-2">
            <button type="submit" className="dc-btn-primary text-xs">
              Create &amp; Log Task
            </button>
            <button type="button" onClick={() => setShowCreate(false)} className="dc-btn-secondary text-xs">
              Cancel
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <LoadingState message="Loading municipal inspection tasks..." />
      ) : filteredTasks.length === 0 ? (
        <EmptyState
          title="No inspection tasks match current filter"
          description="Create a new field inspection task or clear your status filter."
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Task Queue List */}
          <div className="lg:col-span-5 space-y-2.5">
            {filteredTasks.map((task) => (
              <button
                key={task._id}
                type="button"
                onClick={() => setSelectedTask(task)}
                className={`w-full text-left dc-card p-4 transition-all space-y-2 ${
                  selectedTask?._id === task._id ? 'ring-2 ring-[#1769AA] border-[#1769AA]' : 'hover:border-slate-300'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold text-[#1769AA]">{task.taskId}</span>
                  <div className="flex items-center gap-1.5">
                    <SeverityBadge severity={task.priority} />
                    <StatusBadge status={task.status} />
                  </div>
                </div>
                <div className="text-xs font-bold text-[#102A43]">{task.title}</div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                  <span>
                    {task.drainCode || 'General'} &middot;{' '}
                    {task.assignedOfficerRef ? task.assignedOfficerRef.name : 'Unassigned'}
                  </span>
                  <ProvenanceBadge provenance={task.provenance} />
                </div>
              </button>
            ))}
          </div>

          {/* Selected Task Workbench */}
          <div className="lg:col-span-7">
            {selectedTask && (
              <div className="dc-card p-5 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#1769AA]">{selectedTask.taskId}</span>
                      <SeverityBadge severity={selectedTask.priority} />
                      <StatusBadge status={selectedTask.status} />
                    </div>
                    <h2 className="mt-1.5 text-base font-bold text-[#102A43]">{selectedTask.title}</h2>
                    <p className="mt-1 text-xs text-slate-600">{selectedTask.description}</p>
                  </div>
                </div>

                {/* Metadata Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                  <div className="rounded-lg bg-slate-50 p-3 border border-slate-200/70">
                    <div className="text-[10px] font-semibold uppercase text-slate-500">Drain Location</div>
                    <div className="mt-1 font-mono font-bold text-[#102A43]">{selectedTask.drainCode || '—'}</div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3 border border-slate-200/70">
                    <div className="text-[10px] font-semibold uppercase text-slate-500">Assigned Officer</div>
                    <div className="mt-1 font-semibold text-[#102A43] flex items-center gap-1">
                      <UserCheck className="h-3.5 w-3.5 text-[#0D9488]" />
                      {selectedTask.assignedOfficerRef?.name || 'Unassigned'}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3 border border-slate-200/70">
                    <div className="text-[10px] font-semibold uppercase text-slate-500">Completed At</div>
                    <div className="mt-1 font-mono text-[11px] text-[#102A43]">
                      {selectedTask.completedAt ? new Date(selectedTask.completedAt).toLocaleString() : 'Active'}
                    </div>
                  </div>
                </div>

                {/* Status Transition Controls */}
                <div className="rounded-xl border border-slate-200 bg-[#F4F7FB] p-4 space-y-3">
                  <div className="text-xs font-bold text-[#102A43] flex items-center gap-1.5">
                    <ClipboardCheck className="h-4 w-4 text-[#1769AA]" /> Workflow Status Progression
                  </div>
                  {(selectedTask.status === 'IN_PROGRESS' || selectedTask.status === 'FIELD_VERIFIED') && (
                    <input
                      value={resolutionRemarks}
                      onChange={(e) => setResolutionRemarks(e.target.value)}
                      placeholder="Optional resolution remarks (recorded upon RESOLVED/CLOSED)"
                      className="dc-input text-xs bg-white"
                    />
                  )}
                  <div className="flex flex-wrap gap-2">
                    {(NEXT_STATUSES[selectedTask.status] || []).map((next) => (
                      <button
                        key={next}
                        type="button"
                        disabled={transitioning}
                        onClick={() => handleTransition(selectedTask._id, next)}
                        className="dc-btn-primary py-1.5 px-3 text-xs"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Move to {next.replace(/_/g, ' ')}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Field Notes */}
                <div className="space-y-2.5">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                    Field Inspection Notes ({selectedTask.inspectionNotes.length})
                  </h3>
                  <form onSubmit={handleAddNote} className="flex gap-2">
                    <input
                      aria-label="Add inspection field note"
                      value={fieldNote}
                      onChange={(e) => setFieldNote(e.target.value)}
                      placeholder="Add timestamped inspection observation..."
                      className="dc-input text-xs"
                    />
                    <button type="submit" className="dc-btn-secondary text-xs shrink-0">
                      <MessageSquarePlus className="h-3.5 w-3.5" /> Add Note
                    </button>
                  </form>
                  <div className="space-y-2">
                    {selectedTask.inspectionNotes.map((n, idx) => (
                      <div key={idx} className="rounded-lg border border-slate-200 p-2.5 text-xs">
                        <div className="flex justify-between text-[11px] text-slate-500">
                          <span className="font-semibold text-[#102A43]">{n.authorName}</span>
                          <span>{new Date(n.createdAt).toLocaleString()}</span>
                        </div>
                        <p className="mt-1 text-slate-700">{n.note}</p>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Verification Photo Upload */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                      Field Verification Photographs ({selectedTask.verificationPhotos.length})
                    </h3>
                    <label className="dc-btn-secondary py-1 px-2.5 text-xs cursor-pointer">
                      <Upload className="h-3.5 w-3.5" /> Attach Photo
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={handleUploadEvidence}
                        className="hidden"
                      />
                    </label>
                  </div>
                  {selectedTask.verificationPhotos.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {selectedTask.verificationPhotos.map((url, idx) => (
                        <img
                          key={idx}
                          src={url}
                          alt={`Verification ${idx + 1}`}
                          className="h-20 w-24 rounded-lg object-cover border border-slate-200"
                        />
                      ))}
                    </div>
                  )}
                </div>

                {/* Status Audit Trail */}
                <div className="space-y-2 border-t border-slate-100 pt-4">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5" /> Status Change Audit Trail
                  </h3>
                  <div className="space-y-1.5">
                    {selectedTask.statusHistory.map((h, i) => (
                      <div key={i} className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                        <span>
                          <strong>{h.from}</strong> &rarr; <strong>{h.to}</strong> by {h.changedByName}
                          {h.reason ? ` (${h.reason})` : ''}
                        </span>
                        <span className="font-mono text-[10px] text-slate-400">
                          {new Date(h.timestamp).toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
