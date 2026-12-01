<script setup lang="ts">
import type { CaseStage, ServiceType, StageAction, WorkTask, WorkspaceCase } from '@gks/shared';

/**
 * Process tab (1G-17, rebuilt 1G-31) — run one case from where it stands.
 *
 * Staff used to move a case by picking its next stage out of a select of all
 * 21, most of which the server then refused. The server now sends the moves
 * that exist from here (`stagePlan`): the step forward as one button, a
 * decision as its two outcomes, a jump over unrecorded steps, the step back,
 * and — kept apart — pause, close and cancel. A move that loses something asks
 * for a reason inline; nothing here opens a modal.
 *
 * A GKS case also runs its extra school (§3.11) as a linked case of its own
 * (1G-32): the scholarship and the second school move independently, because
 * a student may leave for the second school while GKS carries on.
 */
type Tab = 'overview' | 'process' | 'documents' | 'payments' | 'activity';

const props = defineProps<{ workspaceCase: WorkspaceCase }>();
const emit = defineEmits<{ changed: []; open: [tab: Tab]; 'select-case': [id: string] }>();

const api = useApi();
type Paginated<T> = { items: T[] };

const staff = ref<StaffMember[]>([]);
const tasks = ref<WorkTask[]>([]);
const busy = ref(false);
const errorMsg = ref<string | null>(null);
const notice = ref<string | null>(null);

const caseId = computed(() => props.workspaceCase.id);
const plan = computed(() => props.workspaceCase.stagePlan);

async function loadSide() {
  const [people, taskList] = await Promise.all([
    api.get<StaffMember[]>('/users/staff'),
    api.get<Paginated<WorkTask>>('/work-tasks', { query: { caseId: caseId.value, limit: 50 } }),
  ]);
  staff.value = people;
  tasks.value = taskList.items;
}
onMounted(loadSide);
watch(caseId, () => {
  pending.value = null;
  reason.value = '';
  notice.value = null;
  extraOpen.value = false;
  loadSide();
});

async function act(action: () => Promise<unknown>, done?: string) {
  busy.value = true;
  errorMsg.value = null;
  notice.value = null;
  try {
    await action();
    notice.value = done ?? null;
    emit('changed');
    await loadSide();
  } catch (err) {
    errorMsg.value = apiErrorMessage(err, 'Үйлдэл амжилтгүй боллоо');
  } finally {
    busy.value = false;
  }
}

/** The portal's tab names map onto the workspace's five. */
const TAB_FOR = {
  overview: 'overview',
  contract: 'payments',
  payment: 'payments',
  documents: 'documents',
  application: 'process',
  visa: 'process',
  departure: 'process',
} as const satisfies Record<string, Tab>;

const TAB_LABEL: Record<Tab, string> = {
  overview: 'Тойм',
  process: 'Процесс',
  documents: 'Бичиг баримт',
  payments: 'Төлбөр',
  activity: 'Түүх',
};

// ── Moving the stage ───────────────────────────────────────────────────────
/** An action waiting for its reason before it is sent. */
const pending = ref<StageAction | null>(null);
const reason = ref('');

function move(action: StageAction) {
  if (action.reasonRequired || action.kind === 'FAIL') {
    pending.value = action;
    reason.value = '';
    return;
  }
  return send(action);
}

function send(action: StageAction) {
  if (action.reasonRequired && !reason.value.trim()) {
    errorMsg.value = 'Шалтгаанаа бичнэ үү.';
    return;
  }
  return act(async () => {
    await api.post(`/cases/${caseId.value}/transitions`, {
      toStage: action.toStage,
      reason: reason.value.trim() || undefined,
    });
    pending.value = null;
    reason.value = '';
  }, `«${CASE_STAGE_LABELS[action.toStage]}» шат руу шилжлээ.`);
}

function stepBack() {
  const back = plan.value.back;
  if (!back) return;
  return act(
    () => api.post(`/cases/${caseId.value}/step-back`, {}),
    `«${CASE_STAGE_LABELS[back.toStage]}» шат руу буцаалаа.`,
  );
}

const ACTION_ICON: Record<StageAction['kind'], string> = {
  FORWARD: 'arrow-right',
  PASS: 'check',
  FAIL: 'x',
  SKIP: 'skip-forward',
  RESUME: 'play',
  HOLD: 'pause',
  CANCEL: 'ban',
  CLOSE: 'archive',
};

function buttonVariant(action: StageAction): 'accent' | 'secondary' | 'danger' {
  if (action.kind === 'FAIL') return 'secondary';
  if (action.kind === 'CANCEL') return 'danger';
  if (action.kind === 'HOLD' || action.kind === 'CLOSE') return 'secondary';
  return 'accent';
}

const resumeActions = computed(() => plan.value.primary.filter((action) => action.kind === 'RESUME'));
const mainActions = computed(() => plan.value.primary.filter((action) => action.kind !== 'RESUME'));

// ── The stepper ────────────────────────────────────────────────────────────
/** When each stage was reached, from the case's own history. */
const reachedAt = computed(() => {
  const map = new Map<CaseStage, string>();
  for (const transition of [...props.workspaceCase.transitions].reverse()) {
    map.set(transition.toStage, transition.createdAt);
  }
  return map;
});

const line = computed(() => plan.value.line);
const currentIndex = computed(() => line.value.indexOf(props.workspaceCase.stage));
const offLine = computed(() => currentIndex.value < 0);

/** For a case off its line (paused, refused, closed), the last stage it stood on. */
const lastOnLine = computed(() => {
  for (const transition of props.workspaceCase.transitions) {
    if (line.value.includes(transition.fromStage)) return line.value.indexOf(transition.fromStage);
  }
  return -1;
});

function stageState(index: number): 'done' | 'current' | 'todo' {
  const at = offLine.value ? lastOnLine.value : currentIndex.value;
  if (index < at || (offLine.value && index === at)) return 'done';
  return index === at ? 'current' : 'todo';
}

/** The stepper rows: the line, with an off-line stage shown where the case left it. */
const steps = computed(() => {
  const rows: { stage: CaseStage; state: 'done' | 'current' | 'todo'; off: boolean }[] = line.value.map((stage, index) => ({
    stage,
    state: stageState(index),
    off: false,
  }));
  if (offLine.value) {
    rows.splice(lastOnLine.value + 1, 0, { stage: props.workspaceCase.stage, state: 'current', off: true });
  }
  return rows;
});

const stepCount = computed(() => `${Math.max(0, currentIndex.value) + 1} / ${line.value.length}`);

// ── Extra school beside a GKS case (1G-32) ────────────────────────────────
const isGks = computed(() => props.workspaceCase.serviceType === 'GKS_SCHOLARSHIP');
const regularChoice = computed(() => props.workspaceCase.universityChoices.find((choice) => choice.track === 'REGULAR'));
const extraOpen = ref(false);
const extraService = ref<ServiceType>('BACHELOR');
const extraUniversityId = ref('');
const { universities, loading: universitiesLoading, load: loadUniversities } = useUniversityCatalogue();
const universityOptions = computed(() => toUniversityOptions(universities.value, 'Сургууль сонгоогүй'));

const EXTRA_SERVICE_OPTIONS = (['BACHELOR', 'MASTER', 'PHD', 'LANGUAGE_PREP'] as const).map((value) => ({
  value,
  label: SERVICE_LABELS[value],
}));

async function startExtra() {
  extraOpen.value = true;
  extraUniversityId.value = regularChoice.value?.universityId ?? '';
  await nextTick();
  document.getElementById('gks-extra-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  if (!universities.value.length) await loadUniversities();
}

function openExtra() {
  return act(async () => {
    const created = await api.post<{ id: string; code: string }>(`/cases/${caseId.value}/extra-school`, {
      serviceType: extraService.value,
      universityId: extraUniversityId.value || undefined,
    });
    extraOpen.value = false;
    emit('changed');
    emit('select-case', created.id);
  }, 'Нэмэлт сургуулийн хэрэг нээгдлээ.');
}

// ── Assignment ─────────────────────────────────────────────────────────────
const consultantId = ref('');
const docOfficerId = ref('');
watch(
  () => props.workspaceCase,
  (row) => {
    consultantId.value = row.assignedConsultant?.id ?? '';
    docOfficerId.value = row.assignedDocOfficer?.id ?? '';
  },
  { immediate: true },
);

const consultantOptions = computed(() => [
  { value: '', label: 'Хариуцагчгүй' },
  ...staff.value
    .filter((person) => person.role === 'ADMIN' || person.role === 'CONSULTANT')
    .map((person) => ({ value: person.id, label: person.name ?? person.email ?? person.id })),
]);
const docOfficerOptions = computed(() => [
  { value: '', label: 'Хариуцагчгүй' },
  ...staff.value
    .filter((person) => person.role === 'ADMIN' || person.role === 'DOC_OFFICER')
    .map((person) => ({ value: person.id, label: person.name ?? person.email ?? person.id })),
]);

function saveAssignment() {
  return act(
    () =>
      api.patch(`/cases/${caseId.value}/assign`, {
        assignedConsultantId: consultantId.value || undefined,
        assignedDocOfficerId: docOfficerId.value || undefined,
      }),
    'Хариуцагч хадгалагдлаа.',
  );
}

function setTaskStatus(task: WorkTask, status: WorkTask['status']) {
  return act(() => api.patch(`/work-tasks/${task.id}`, { status }));
}

function isOverdue(task: WorkTask): boolean {
  return Boolean(task.dueAt) && task.status !== 'DONE' && new Date(task.dueAt!).getTime() < Date.now();
}
</script>

<template>
  <div class="gks-cproc">
    <DsCard v-if="errorMsg" accent><p class="gks-cproc__error">{{ errorMsg }}</p></DsCard>

    <!-- An extra school says whose contract it runs under. -->
    <DsCard v-if="workspaceCase.parentCase">
      <p class="gks-cproc__linked">
        <DsIcon name="link" :size="16" />
        <span>
          Энэ бол <strong>{{ workspaceCase.parentCase.code }}</strong> GKS гэрээнд хамаарах нэмэлт сургууль — гэрээ,
          төлбөр нь GKS хэрэг дээрээ байна.
        </span>
        <button type="button" class="gks-cproc__link-btn" @click="emit('select-case', workspaceCase.parentCase.id)">
          GKS хэрэг рүү →
        </button>
      </p>
    </DsCard>

    <div class="gks-cproc__cols">
      <div class="gks-cproc__main">
        <!-- ── Where the case is, and the one thing to do next ── -->
        <DsCard accent>
          <div class="gks-cproc__now">
            <div class="gks-cproc__now-head">
              <span class="gks-eyebrow">
                {{ SERVICE_LABELS[workspaceCase.serviceType] }} · {{ workspaceCase.code }}
                <template v-if="!offLine"> · алхам {{ stepCount }}</template>
              </span>
              <h2 class="gks-cproc__stage">
                {{ CASE_STAGE_LABELS[workspaceCase.stage] }}
                <DsBadge v-if="offLine && workspaceCase.stage !== 'GKS_NOT_SELECTED'" :tone="CASE_STAGE_TONE[workspaceCase.stage]">үндсэн урсгалаас гарсан</DsBadge>
              </h2>
              <p v-if="plan.guide" class="gks-cproc__guide">
                {{ plan.guide }}
                <button
                  v-if="TAB_FOR[plan.guideTab] !== 'process' && TAB_FOR[plan.guideTab] !== 'overview'"
                  type="button"
                  class="gks-cproc__link-btn"
                  @click="emit('open', TAB_FOR[plan.guideTab])"
                >
                  {{ TAB_LABEL[TAB_FOR[plan.guideTab]] }} хэсэг →
                </button>
              </p>
            </div>

            <p v-if="notice" class="gks-cproc__notice">
              <DsIcon name="check" :size="14" /> {{ notice }}
            </p>

            <!-- The decision or the step forward. -->
            <div v-if="mainActions.length" class="gks-cproc__actions">
              <span class="gks-cproc__actions-label">
                {{ mainActions.some((a) => a.kind === 'PASS' || a.kind === 'FAIL') ? 'Хариу ирсэн үү?' : 'Дараагийн алхам' }}
              </span>
              <div class="gks-cproc__buttons">
                <DsButton
                  v-for="action in mainActions"
                  :key="action.toStage + action.kind"
                  :variant="buttonVariant(action)"
                  :icon-left="ACTION_ICON[action.kind]"
                  :disabled="busy"
                  @click="move(action)"
                >
                  {{ action.label }}
                </DsButton>
              </div>
            </div>

            <!-- GKS: the extra school is the other half of the contract (1G-32). -->
            <div v-if="isGks && !workspaceCase.parentCaseId && (workspaceCase.extraCases.length || plan.canOpenExtraSchool)" class="gks-cproc__actions">
              <span class="gks-cproc__actions-label">Нэмэлт сургууль</span>
              <div class="gks-cproc__buttons">
                <DsButton
                  v-for="extra in workspaceCase.extraCases"
                  :key="extra.id"
                  variant="secondary"
                  icon-right="arrow-right"
                  @click="emit('select-case', extra.id)"
                >
                  {{ universityName(extra.university, extra.code) }} · {{ CASE_STAGE_LABELS[extra.stage] }}
                </DsButton>
                <DsButton
                  v-if="plan.canOpenExtraSchool && !extraOpen"
                  :variant="workspaceCase.stage === 'GKS_NOT_SELECTED' ? 'accent' : 'secondary'"
                  icon-left="plus"
                  @click="startExtra"
                >
                  Нэмэлт сургууль нээх
                </DsButton>
              </div>
            </div>

            <!-- A paused case resumes where it has been. -->
            <div v-if="resumeActions.length" class="gks-cproc__actions">
              <span class="gks-cproc__actions-label">Хаанаас үргэлжлүүлэх вэ?</span>
              <div class="gks-cproc__buttons">
                <DsButton
                  v-for="action in resumeActions"
                  :key="action.toStage"
                  variant="secondary"
                  icon-left="play"
                  size="sm"
                  :disabled="busy"
                  @click="move(action)"
                >
                  {{ CASE_STAGE_LABELS[action.toStage] }}
                </DsButton>
              </div>
            </div>

            <!-- Money or a signature moves it — say where. -->
            <div v-if="plan.systemStep" class="gks-cproc__system">
              <DsIcon name="wallet" :size="18" />
              <div class="gks-cproc__system-text">
                <p class="gks-cproc__system-label">{{ plan.systemStep.label }}</p>
                <p class="gks-cproc__system-desc">{{ plan.systemStep.description }}</p>
              </div>
              <DsButton size="sm" variant="secondary" icon-right="arrow-right" @click="emit('open', TAB_FOR[plan.systemStep.tab])">
                {{ TAB_LABEL[TAB_FOR[plan.systemStep.tab]] }}
              </DsButton>
            </div>

            <!-- A move that loses something: say why, inline. -->
            <div v-if="pending" class="gks-cproc__confirm">
              <p class="gks-cproc__confirm-title">
                «{{ pending.label }}» → {{ CASE_STAGE_LABELS[pending.toStage] }}
              </p>
              <DsTextarea
                v-model="reason"
                :rows="2"
                :label="pending.reasonRequired ? 'Шалтгаан (заавал)' : 'Тэмдэглэл (заавал биш)'"
              />
              <div class="gks-cproc__buttons">
                <DsButton
                  :variant="pending.kind === 'CANCEL' ? 'danger' : 'accent'"
                  :loading="busy"
                  :disabled="pending.reasonRequired && !reason.trim()"
                  @click="send(pending)"
                >
                  Баталгаажуулах
                </DsButton>
                <DsButton variant="ghost" @click="pending = null">Болих</DsButton>
              </div>
            </div>

            <div v-if="plan.skip.length || plan.back" class="gks-cproc__minor">
              <details v-if="plan.skip.length" class="gks-cproc__skip">
                <summary>Алхам алгасах</summary>
                <p class="gks-cproc__hint">Бүртгээгүй өнгөрсөн алхмуудыг түүхэнд «алгассан шат» гэж тэмдэглэнэ.</p>
                <div class="gks-cproc__buttons">
                  <DsButton
                    v-for="action in plan.skip"
                    :key="action.toStage"
                    size="sm"
                    variant="secondary"
                    icon-left="skip-forward"
                    :disabled="busy"
                    @click="move(action)"
                  >
                    {{ action.label }}
                  </DsButton>
                </div>
              </details>
              <DsButton
                v-if="plan.back"
                size="sm"
                variant="ghost"
                icon-left="undo-2"
                :disabled="busy"
                class="gks-cproc__back"
                @click="stepBack"
              >
                {{ plan.back.label }}
              </DsButton>
            </div>
          </div>
        </DsCard>

        <!-- ── The road, behind and ahead ── -->
        <DsCard title="Үйлчилгээний явц" :eyebrow="SERVICE_LABELS[workspaceCase.serviceType]">
          <ol class="gks-cproc__steps">
            <li
              v-for="step in steps"
              :key="step.stage + step.off"
              class="gks-cproc__step"
              :class="[`gks-cproc__step--${step.state}`, { 'gks-cproc__step--after-off': offLine && !step.off && step.state === 'todo' }]"
            >
              <span class="gks-cproc__marker" :class="{ 'gks-cproc__marker--off': step.off }">
                <DsIcon v-if="step.off" name="corner-down-right" :size="12" />
                <DsIcon v-else-if="step.state === 'done'" name="check" :size="12" />
                <span v-else class="gks-cproc__dot" />
              </span>
              <span class="gks-cproc__step-label">{{ CASE_STAGE_LABELS[step.stage] }}</span>
              <span class="gks-cproc__step-date gks-tnum">
                {{ step.state === 'todo' ? '' : formatDate(reachedAt.get(step.stage)) }}
              </span>
            </li>
          </ol>
        </DsCard>

        <!-- ── GKS: the extra school runs beside it (1G-32) ── -->
        <DsCard v-if="isGks && !workspaceCase.parentCaseId" title="Нэмэлт сургууль" eyebrow="GKS гэрээний §3.11">
          <ul v-if="workspaceCase.extraCases.length" class="gks-cproc__extras">
            <li v-for="extra in workspaceCase.extraCases" :key="extra.id" class="gks-cproc__extra">
              <div>
                <p class="gks-cproc__desk-label">{{ extra.code }} · {{ SERVICE_LABELS[extra.serviceType] }}</p>
                <p class="gks-cproc__desk-value">{{ universityName(extra.university, 'Сургууль сонгоогүй') }}</p>
              </div>
              <DsBadge :tone="CASE_STAGE_TONE[extra.stage]">{{ CASE_STAGE_LABELS[extra.stage] }}</DsBadge>
              <DsButton size="sm" variant="secondary" icon-right="arrow-right" @click="emit('select-case', extra.id)">
                Удирдах
              </DsButton>
            </li>
          </ul>
          <p v-else-if="!extraOpen" class="gks-cproc__muted">
            GKS-ийн хажуугаар зуучлах сургууль ({{ regularChoice ? universityName(regularChoice.university, '') : 'сонгоогүй' }})
            тусдаа хэрэг болж өөрийн мэдүүлэг, виз, явах бэлтгэлээр явна. GKS хэрэг үүнээс үл хамааран үргэлжилнэ.
          </p>

          <div v-if="extraOpen" id="gks-extra-form" class="gks-cproc__form gks-cproc__form--extra">
            <DsSelect v-model="extraService" label="Хөтөлбөр" :options="EXTRA_SERVICE_OPTIONS" />
            <DsCombobox
              v-model="extraUniversityId"
              label="Сургууль"
              :options="universityOptions"
              :loading="universitiesLoading"
              placeholder="Сургуулийн нэрээр хайх"
            />
            <div class="gks-cproc__buttons">
              <DsButton variant="accent" icon-left="plus" :loading="busy" @click="openExtra">Нэмэлт сургууль нээх</DsButton>
              <DsButton variant="ghost" @click="extraOpen = false">Болих</DsButton>
            </div>
          </div>
          <DsButton
            v-else-if="workspaceCase.stagePlan.canOpenExtraSchool"
            size="sm"
            variant="secondary"
            icon-left="plus"
            @click="startExtra"
          >
            Нэмэлт сургууль нээх
          </DsButton>
        </DsCard>

        <DsCard title="Сургууль ба виз">
          <div class="gks-cproc__desks">
            <div class="gks-cproc__desk">
              <div>
                <p class="gks-cproc__desk-label">Мэдүүлэг</p>
                <p class="gks-cproc__desk-value">
                  {{ workspaceCase.application ? APPLICATION_STATUS_LABELS[workspaceCase.application.status] : 'Нээгээгүй' }}
                </p>
              </div>
              <DsButton
                size="sm"
                variant="secondary"
                icon-right="arrow-up-right"
                @click="navigateTo(`/admin/applications/${workspaceCase.id}`)"
              >
                Мэдүүлгийн самбар
              </DsButton>
            </div>

            <!-- 1E-13: the further schools the same materials went to. -->
            <div v-for="extra in workspaceCase.parallelApplications" :key="extra.id" class="gks-cproc__desk">
              <div>
                <p class="gks-cproc__desk-label">Зэрэгцээ мэдүүлэг · {{ universityName(extra.university, UNKNOWN_LABEL) }}</p>
                <p class="gks-cproc__desk-value">
                  {{ APPLICATION_STATUS_LABELS[extra.status] }}
                  <span v-if="extra.decidedAt ?? extra.submittedAt" class="gks-tnum">
                    · {{ formatDate(extra.decidedAt ?? extra.submittedAt) }}
                  </span>
                </p>
              </div>
            </div>

            <div class="gks-cproc__desk">
              <div>
                <p class="gks-cproc__desk-label">Виз</p>
                <p class="gks-cproc__desk-value">
                  {{ workspaceCase.visaCase ? VISA_STATUS_LABELS[workspaceCase.visaCase.status] : 'Эхлээгүй' }}
                  <span v-if="workspaceCase.visaCase?.appointmentAt" class="gks-tnum">
                    · {{ formatDate(workspaceCase.visaCase.appointmentAt) }}
                  </span>
                </p>
              </div>
              <DsButton size="sm" variant="secondary" icon-right="arrow-up-right" @click="navigateTo('/admin/visa')">
                Визний самбар
              </DsButton>
            </div>

            <div v-if="workspaceCase.departurePlan" class="gks-cproc__desk">
              <div>
                <p class="gks-cproc__desk-label">Явахын өмнөх бэлтгэл</p>
                <p class="gks-cproc__desk-value gks-tnum">{{ formatDate(workspaceCase.departurePlan.departureAt) }}</p>
              </div>
            </div>
          </div>
        </DsCard>

        <DsCard title="Дотоод ажил" :eyebrow="`${tasks.length} даалгавар`">
          <p v-if="!tasks.length" class="gks-cproc__muted">Энэ үйлчилгээнд даалгавар үүсээгүй байна.</p>
          <ul v-else class="gks-cproc__tasks">
            <li v-for="task in tasks" :key="task.id" class="gks-cproc__task">
              <div class="gks-cproc__task-text">
                <p class="gks-cproc__task-title">{{ task.title }}</p>
                <p class="gks-cproc__task-meta">
                  {{ WORK_TASK_TYPE_LABELS[task.type] }} ·
                  {{ task.assignee?.name ?? 'Хариуцагчгүй' }}
                  <span v-if="task.dueAt" class="gks-tnum" :class="{ 'gks-cproc__late': isOverdue(task) }">
                    · {{ formatDate(task.dueAt) }}
                  </span>
                </p>
              </div>
              <DsBadge :tone="isOverdue(task) ? 'danger' : task.status === 'DONE' ? 'success' : 'neutral'">
                {{ WORK_TASK_STATUS_LABELS[task.status] }}
              </DsBadge>
              <DsButton
                v-if="task.status !== 'DONE' && task.status !== 'CANCELLED'"
                size="sm"
                variant="ghost"
                :loading="busy"
                @click="setTaskStatus(task, 'DONE')"
              >
                Дуусгах
              </DsButton>
            </li>
          </ul>
          <NuxtLink to="/admin/work-tasks" class="gks-cproc__link">Бүх даалгавар →</NuxtLink>
        </DsCard>
      </div>

      <aside class="gks-cproc__side">
        <DsCard title="Хариуцагч">
          <div class="gks-cproc__form">
            <DsSelect v-model="consultantId" label="Зөвлөх" :options="consultantOptions" />
            <DsSelect v-model="docOfficerId" label="Баримт хариуцагч" :options="docOfficerOptions" />
            <DsButton size="sm" variant="secondary" :loading="busy" @click="saveAssignment">Хадгалах</DsButton>
          </div>
        </DsCard>

        <DsCard v-if="plan.exits.length" title="Бусад үйлдэл">
          <div class="gks-cproc__form">
            <DsButton
              v-for="action in plan.exits"
              :key="action.kind"
              size="sm"
              :variant="buttonVariant(action)"
              :icon-left="ACTION_ICON[action.kind]"
              :disabled="busy"
              @click="move(action)"
            >
              {{ action.label }}
            </DsButton>
            <p class="gks-cproc__hint">Шалтгааныг заавал бичнэ — түүхэнд хадгалагдана.</p>
          </div>
        </DsCard>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.gks-cproc { display: flex; flex-direction: column; gap: var(--sp-4); }
.gks-cproc__cols { display: grid; grid-template-columns: minmax(0, 1fr) 300px; gap: var(--sp-4); align-items: start; }
.gks-cproc__main, .gks-cproc__side { display: flex; flex-direction: column; gap: var(--sp-4); min-width: 0; }
.gks-cproc__error { color: var(--danger-fg); }

.gks-cproc__linked { display: flex; align-items: center; gap: var(--sp-2); flex-wrap: wrap; font-size: var(--fs-body-sm); }
.gks-cproc__link-btn {
  border: 0;
  background: none;
  padding: 0;
  font: inherit;
  font-size: var(--fs-body-sm);
  color: var(--brand-700);
  cursor: pointer;
}

.gks-cproc__now { display: flex; flex-direction: column; gap: var(--sp-4); }
.gks-cproc__now-head { display: flex; flex-direction: column; gap: var(--sp-1); }
.gks-cproc__stage {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  flex-wrap: wrap;
  font-size: var(--fs-h3, 1.375rem);
  font-weight: var(--fw-semibold);
  color: var(--text-strong);
}
.gks-cproc__guide { font-size: var(--fs-body-sm); color: var(--text-muted); }
.gks-cproc__notice {
  display: inline-flex;
  align-items: center;
  gap: var(--sp-1);
  font-size: var(--fs-caption);
  color: var(--green-700, var(--green-600));
}

.gks-cproc__actions { display: flex; flex-direction: column; gap: var(--sp-2); }
.gks-cproc__actions-label { font-size: var(--fs-caption); font-weight: var(--fw-semibold); color: var(--text-subtle); }
.gks-cproc__buttons { display: flex; flex-wrap: wrap; gap: var(--sp-2); }

.gks-cproc__system {
  display: flex;
  align-items: center;
  gap: var(--sp-3);
  padding: var(--sp-3) var(--sp-4);
  border-radius: var(--radius-md, 8px);
  background: var(--surface-sunken, var(--n-50));
  color: var(--text-muted);
}
.gks-cproc__system-text { flex: 1; min-width: 0; }
.gks-cproc__system-label { font-size: var(--fs-body-sm); font-weight: var(--fw-semibold); color: var(--text-strong); }
.gks-cproc__system-desc { font-size: var(--fs-caption); }

.gks-cproc__confirm {
  display: flex;
  flex-direction: column;
  gap: var(--sp-3);
  padding: var(--sp-4);
  border: var(--border-hair) solid var(--line-soft);
  border-radius: var(--radius-md, 8px);
}
.gks-cproc__confirm-title { font-size: var(--fs-body-sm); font-weight: var(--fw-semibold); color: var(--text-strong); }

.gks-cproc__minor {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--sp-3);
  flex-wrap: wrap;
  padding-top: var(--sp-3);
  border-top: var(--border-hair) solid var(--line-hairline);
}
.gks-cproc__skip summary { cursor: pointer; font-size: var(--fs-body-sm); color: var(--text-muted); }
.gks-cproc__skip[open] { display: flex; flex-direction: column; gap: var(--sp-2); }
.gks-cproc__back { margin-left: auto; }

.gks-cproc__steps { display: flex; flex-direction: column; }
.gks-cproc__step { display: flex; align-items: center; gap: var(--sp-3); padding: var(--sp-2) 0; font-size: var(--fs-body-sm); }
.gks-cproc__marker {
  flex: none;
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: var(--radius-pill);
  border: var(--border-hair) solid var(--line-soft);
  background: var(--surface-card);
  color: var(--text-inverse);
}
.gks-cproc__marker--off { background: var(--warning-bg, var(--n-100)); color: var(--text-strong); }
.gks-cproc__dot { width: 6px; height: 6px; border-radius: var(--radius-pill); background: var(--n-300); }
.gks-cproc__step--done .gks-cproc__marker { background: var(--green-600); border-color: var(--green-600); }
.gks-cproc__step--current .gks-cproc__marker { border-color: var(--brand-600); box-shadow: 0 0 0 3px var(--surface-selected); }
.gks-cproc__step--current .gks-cproc__dot { background: var(--brand-600); }
.gks-cproc__step--current .gks-cproc__step-label { font-weight: var(--fw-semibold); color: var(--text-strong); }
.gks-cproc__step--todo .gks-cproc__step-label { color: var(--text-subtle); }
.gks-cproc__step--after-off { opacity: 0.55; }
.gks-cproc__step-label { flex: 1; min-width: 0; }
.gks-cproc__step-date { font-size: var(--fs-caption); color: var(--text-subtle); }

.gks-cproc__extras { display: flex; flex-direction: column; gap: var(--sp-3); }
.gks-cproc__extra { display: flex; align-items: center; gap: var(--sp-3); flex-wrap: wrap; }
.gks-cproc__extra > div { flex: 1; min-width: 0; }

.gks-cproc__desks { display: flex; flex-direction: column; gap: var(--sp-3); }
.gks-cproc__desk { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3); flex-wrap: wrap; }
.gks-cproc__desk-label { font-size: var(--fs-caption); color: var(--text-subtle); }
.gks-cproc__desk-value { font-size: var(--fs-body-sm); font-weight: var(--fw-medium); color: var(--text-strong); }

.gks-cproc__tasks { display: flex; flex-direction: column; margin-bottom: var(--sp-3); }
.gks-cproc__task {
  display: flex;
  align-items: center;
  gap: var(--sp-3);
  padding: var(--sp-3) 0;
  border-bottom: var(--border-hair) solid var(--line-hairline);
}
.gks-cproc__task:last-child { border-bottom: 0; }
.gks-cproc__task-text { flex: 1; min-width: 0; }
.gks-cproc__task-title { font-size: var(--fs-body-sm); color: var(--text-strong); }
.gks-cproc__task-meta { margin-top: 2px; font-size: var(--fs-caption); color: var(--text-subtle); }
.gks-cproc__late { color: var(--danger-fg); font-weight: var(--fw-semibold); }

.gks-cproc__form { display: flex; flex-direction: column; gap: var(--sp-3); align-items: stretch; }
.gks-cproc__form--extra { margin-top: var(--sp-3); }
.gks-cproc__hint { font-size: var(--fs-caption); color: var(--text-subtle); }
.gks-cproc__muted { font-size: var(--fs-body-sm); color: var(--text-subtle); margin-bottom: var(--sp-3); }
.gks-cproc__link { font-size: var(--fs-caption); color: var(--brand-700); text-decoration: none; }

@media (max-width: 1100px) {
  .gks-cproc__cols { grid-template-columns: 1fr; }
}
</style>
