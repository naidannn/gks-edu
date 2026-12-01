<script setup lang="ts">
import type { ClientDetail, CollateralAsset, CollateralContract, CollateralCurrency } from '@gks/shared';

/**
 * Барьцааны гэрээ (1C-10, 1C-46) — language prep only. Signed after the visa
 * is issued and the balance is paid, before departure; released when the
 * student's visa category changes (the office's process, steps 10 and 13).
 *
 * The record holds what the office's Word pledge contract asks for, and
 * «Хэвлэх» saves the form first and prints it, so the sheet always matches the
 * screen. Anything left empty prints as a line to fill in by pen. The pledge is
 * still never priced or invoiced (`gksedu.md` §5.4).
 */
const props = defineProps<{ contractId: string; collateral: CollateralContract | null; client: ClientDetail }>();
const emit = defineEmits<{ changed: [] }>();

const api = useApi();
const config = useRuntimeConfig();

const busy = ref(false);
const error = ref<string | null>(null);
const notice = ref<string | null>(null);

const CURRENCY_OPTIONS: { value: CollateralCurrency; label: string }[] = [
  { value: 'USD', label: 'Ам.доллар (USD)' },
  { value: 'KRW', label: 'Вон (KRW)' },
  { value: 'MNT', label: 'Төгрөг (MNT)' },
  { value: 'EUR', label: 'Евро (EUR)' },
  { value: 'CNY', label: 'Юань (CNY)' },
];
const CERTIFICATE_OPTIONS = [
  { value: '', label: 'Хоосон — гараар зурна' },
  { value: 'true', label: 'Тийм' },
  { value: 'false', label: 'Үгүй' },
];

type AssetRow = Omit<CollateralAsset, 'valuation'> & { valuation: string };

const blankAsset = (owner = ''): AssetRow => ({ name: '', owner, address: '', certificate: '', registeredBy: '', valuation: '' });

const form = reactive({
  isSigned: false,
  startDate: '',
  endDate: '',
  releasedAt: '',
  pledgorLastName: '',
  pledgorFirstName: '',
  pledgorRegister: '',
  pledgorAddress: '',
  pledgorPhone: '',
  pledgorEmail: '',
  securedAmount: '',
  securedCurrency: 'USD' as CollateralCurrency,
  pledgeCertificate: '',
  copies: '2',
  assets: [] as AssetRow[],
});
const file = ref<File | null>(null);

/**
 * The pledgor is whoever owns the property — often a parent. A new record
 * starts from the client (the guardian, for a minor), and staff overwrite it.
 */
function fill(row: CollateralContract | null) {
  const c = props.client;
  const byGuardian = c.isMinor && Boolean(c.guardianLastName);
  form.isSigned = row?.isSigned ?? false;
  form.startDate = row?.startDate?.slice(0, 10) ?? '';
  form.endDate = row?.endDate?.slice(0, 10) ?? '';
  form.releasedAt = row?.releasedAt?.slice(0, 10) ?? '';
  form.pledgorLastName = row ? (row.pledgorLastName ?? '') : (byGuardian ? c.guardianLastName ?? '' : c.lastName);
  form.pledgorFirstName = row ? (row.pledgorFirstName ?? '') : (byGuardian ? c.guardianFirstName ?? '' : c.firstName);
  form.pledgorRegister = row ? (row.pledgorRegister ?? '') : (byGuardian ? c.guardianRegisterNumber ?? '' : c.registerNumber);
  form.pledgorAddress = row ? (row.pledgorAddress ?? '') : (c.address ?? '');
  form.pledgorPhone = row ? (row.pledgorPhone ?? '') : (byGuardian ? c.guardianPhone ?? '' : c.phone);
  form.pledgorEmail = row ? (row.pledgorEmail ?? '') : (byGuardian ? '' : c.email ?? '');
  form.securedAmount = row?.securedAmount ? String(Number(row.securedAmount)) : '';
  form.securedCurrency = row?.securedCurrency ?? 'USD';
  form.pledgeCertificate = row?.pledgeCertificate === null || row?.pledgeCertificate === undefined ? '' : String(row.pledgeCertificate);
  form.copies = String(row?.copies ?? 2);
  form.assets = row?.assets?.length
    ? row.assets.map((asset) => ({ ...asset, valuation: asset.valuation === null ? '' : String(asset.valuation) }))
    : [blankAsset()];
}
watch(() => props.collateral, fill, { immediate: true });

function addAsset() {
  const owner = [form.pledgorLastName, form.pledgorFirstName].filter(Boolean).join(' ');
  form.assets.push(blankAsset(owner && form.pledgorRegister ? `${owner}, ${form.pledgorRegister}` : owner));
}
function removeAsset(index: number) {
  form.assets.splice(index, 1);
  if (!form.assets.length) form.assets.push(blankAsset());
}

const valuationTotal = computed(() =>
  form.assets.reduce((sum, asset) => sum + (asset.valuation.trim() ? Number(asset.valuation) || 0 : 0), 0),
);

const status = computed(() => {
  if (form.releasedAt && props.collateral?.releasedAt) return { tone: 'neutral' as const, text: 'Чөлөөлсөн' };
  if (props.collateral?.isSigned) return { tone: 'success' as const, text: 'Гэрээ хийгдсэн' };
  return { tone: 'warning' as const, text: 'Гэрээ хийгдээгүй' };
});

function body(): FormData {
  const data = new FormData();
  const iso = (value: string) => (value ? new Date(value).toISOString() : '');
  data.append('isSigned', String(form.isSigned));
  data.append('startDate', iso(form.startDate));
  data.append('endDate', iso(form.endDate));
  data.append('releasedAt', iso(form.releasedAt));
  data.append('pledgorLastName', form.pledgorLastName);
  data.append('pledgorFirstName', form.pledgorFirstName);
  data.append('pledgorRegister', form.pledgorRegister);
  data.append('pledgorAddress', form.pledgorAddress);
  data.append('pledgorPhone', form.pledgorPhone);
  data.append('pledgorEmail', form.pledgorEmail);
  data.append('securedAmount', form.securedAmount.replace(/[\s,]/g, ''));
  data.append('securedCurrency', form.securedCurrency);
  data.append('pledgeCertificate', form.pledgeCertificate);
  data.append('copies', form.copies);
  data.append(
    'assets',
    JSON.stringify(
      form.assets.map((asset) => ({
        ...asset,
        valuation: asset.valuation.trim() ? Number(asset.valuation.replace(/[\s,]/g, '')) : null,
      })),
    ),
  );
  if (file.value) data.append('file', file.value);
  return data;
}

async function run(action: () => Promise<void>) {
  busy.value = true;
  error.value = null;
  notice.value = null;
  try {
    await action();
  } catch (err) {
    error.value = apiErrorMessage(err, 'Үйлдэл амжилтгүй боллоо');
  } finally {
    busy.value = false;
  }
}

/** Resolves to the saved record — its number is issued by the server on the first save. */
async function persist() {
  const saved = await api.put<CollateralContract>(`/contracts/${props.contractId}/collateral`, body());
  file.value = null;
  emit('changed');
  return saved;
}

function save() {
  return run(async () => {
    await persist();
    notice.value = 'Барьцааны гэрээний мэдээлэл хадгалагдлаа.';
  });
}

/** Saved first, so the printed sheet is exactly what the form shows. */
function print() {
  return run(async () => {
    const saved = await persist();
    const blob = await api.get<Blob>(`/contracts/${props.contractId}/collateral/print`, { responseType: 'blob' });
    openPdfBlob(blob, `Барьцааны-гэрээ-${(saved.number ?? props.contractId).replace(/[\\/]/g, '-')}.pdf`);
  });
}

function openScan() {
  return run(async () => {
    const { downloadUrl } = await api.get<{ downloadUrl: string }>(`/contracts/${props.contractId}/collateral/scan`);
    const base = String(config.public.apiBase).replace(/\/api\/v1$/, '');
    window.open(`${base}${downloadUrl}`, '_blank', 'noopener');
  });
}
</script>

<template>
  <div class="gks-coll">
    <div class="gks-coll__head">
      <h3 class="gks-coll__title">
        Барьцааны гэрээ<template v-if="collateral?.number"> № {{ collateral.number }}</template>
      </h3>
      <DsBadge :tone="status.tone">{{ status.text }}</DsBadge>
    </div>
    <p class="gks-coll__muted">
      Хэлний бэлтгэлд виз гарч, зуучлалын хөлсний үлдэгдэл төлөгдсөний дараа байгуулна. Мэдээллийг бөглөөд «Хэвлэх»
      дарна — хоосон үлдээсэн талбар хэвлэмэл дээр зураас болж гарах тул гараар нөхөж болно. Гэрээний дугаарыг
      (БГ/26/001) систем анх хадгалахад автоматаар олгоно.
    </p>

    <section class="gks-coll__section">
      <h4 class="gks-coll__label">Гэрээ</h4>
      <div class="gks-coll__grid">
        <DsInput v-model="form.startDate" type="date" label="Байгуулсан (эхлэх) огноо" />
        <DsInput v-model="form.endDate" type="date" label="Дуусах огноо" hint="Хугацааг (сараар) үүнээс тооцно" />
        <DsInput v-model="form.copies" type="number" label="Эх хувь" min="1" max="10" />
      </div>
    </section>

    <section class="gks-coll__section">
      <h4 class="gks-coll__label">Барьцаалуулагч (хөрөнгө өмчлөгч)</h4>
      <div class="gks-coll__grid">
        <DsInput v-model="form.pledgorLastName" label="Овог" />
        <DsInput v-model="form.pledgorFirstName" label="Нэр" />
        <DsInput v-model="form.pledgorRegister" label="Регистрийн дугаар" />
        <DsInput v-model="form.pledgorPhone" label="Утас" />
        <DsInput v-model="form.pledgorEmail" label="И-мэйл" />
        <DsInput v-model="form.pledgorAddress" label="Хаяг" class="gks-coll__wide" />
      </div>
    </section>

    <section class="gks-coll__section">
      <h4 class="gks-coll__label">Баталгааны дүн</h4>
      <div class="gks-coll__grid">
        <DsInput v-model="form.securedAmount" label="Дүн" inputmode="decimal" placeholder="10000" />
        <DsSelect v-model="form.securedCurrency" label="Валют" :options="CURRENCY_OPTIONS" />
        <DsSelect v-model="form.pledgeCertificate" label="Барьцаалбараар гэрчлэгдэх эсэх (2.2)" :options="CERTIFICATE_OPTIONS" />
      </div>
    </section>

    <section class="gks-coll__section">
      <div class="gks-coll__head">
        <h4 class="gks-coll__label">Барьцааны зүйл (2.1)</h4>
        <span v-if="valuationTotal" class="gks-coll__muted gks-tnum">Нийт үнэлгээ: {{ formatMntOrDash(valuationTotal) }}</span>
      </div>
      <div v-for="(asset, index) in form.assets" :key="index" class="gks-coll__asset">
        <div class="gks-coll__asset-head">
          <span class="gks-coll__muted">Хөрөнгө {{ index + 1 }}</span>
          <DsButton size="sm" variant="ghost" icon-left="trash" @click="removeAsset(index)">Хасах</DsButton>
        </div>
        <div class="gks-coll__grid">
          <DsInput v-model="asset.name" label="Хөрөнгийн нэр, зориулалт" placeholder="2 өрөө орон сууц, амины" />
          <DsInput v-model="asset.owner" label="Өмчлөгчийн овог, нэр, РД" />
          <DsInput v-model="asset.certificate" label="Гэрчилгээний / бүртгэлийн дугаар" />
          <DsInput v-model="asset.registeredBy" label="Өмчлөх эрх бүртгэсэн байгууллага" />
          <DsInput v-model="asset.valuation" label="Тохиролцсон үнэлгээ, ₮" inputmode="decimal" />
          <DsInput v-model="asset.address" label="Хөрөнгийн хаяг" class="gks-coll__wide" />
        </div>
      </div>
      <DsButton size="sm" variant="ghost" icon-left="plus" @click="addAsset">Хөрөнгө нэмэх</DsButton>
    </section>

    <section class="gks-coll__section">
      <h4 class="gks-coll__label">Гарын үсэг ба чөлөөлөлт</h4>
      <DsCheckbox v-model="form.isSigned" label="Гэрээ хийгдсэн — талууд гарын үсэг зурсан" />
      <div class="gks-coll__grid">
        <DsInput
          v-model="form.releasedAt"
          type="date"
          label="Барьцаа чөлөөлсөн огноо"
          hint="Визний ангилал солигдсон / хуулийн дагуу буцсан үед"
        />
      </div>
      <DsFileField v-model="file" label="Гарын үсэгтэй барьцааны гэрээний скан" />
    </section>

    <p v-if="error" class="gks-coll__error">{{ error }}</p>
    <p v-else-if="notice" class="gks-coll__notice">{{ notice }}</p>

    <div class="gks-coll__actions">
      <DsButton size="sm" :loading="busy" @click="save">Хадгалах</DsButton>
      <DsButton size="sm" variant="secondary" icon-left="printer" :loading="busy" @click="print">Хэвлэх</DsButton>
      <DsButton v-if="collateral?.filePath" size="sm" variant="ghost" icon-left="file-search" :loading="busy" @click="openScan">
        Гарын үсэгтэй скан
      </DsButton>
    </div>
  </div>
</template>

<style scoped>
.gks-coll { display: flex; flex-direction: column; gap: var(--sp-3); margin-top: var(--sp-4); padding-top: var(--sp-4); border-top: var(--border-hair) solid var(--line-hairline); }
.gks-coll__head { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3); }
.gks-coll__title { font-size: var(--fs-body-sm); font-weight: var(--fw-semibold); color: var(--text-strong); }
.gks-coll__section { display: flex; flex-direction: column; gap: var(--sp-2); }
.gks-coll__label { font-size: var(--fs-caption); font-weight: var(--fw-semibold); color: var(--text-subtle); text-transform: uppercase; letter-spacing: 0.02em; }
.gks-coll__grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: var(--sp-3); }
.gks-coll__wide { grid-column: 1 / -1; }
.gks-coll__asset { display: flex; flex-direction: column; gap: var(--sp-2); padding: var(--sp-3); border: var(--border-hair) solid var(--line-hairline); border-radius: var(--radius-1); }
.gks-coll__asset-head { display: flex; align-items: center; justify-content: space-between; }
.gks-coll__muted { font-size: var(--fs-body-sm); color: var(--text-subtle); }
.gks-coll__actions { display: flex; flex-wrap: wrap; gap: var(--sp-2); }
.gks-coll__error { font-size: var(--fs-body-sm); color: var(--danger-fg); }
.gks-coll__notice { font-size: var(--fs-body-sm); color: var(--success-fg); }
</style>
