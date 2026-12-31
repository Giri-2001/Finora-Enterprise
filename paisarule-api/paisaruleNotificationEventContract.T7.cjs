'use strict';

const crypto = require('node:crypto');

const TYPES = Object.freeze([
  'MEMBERSHIP_WELCOME',
  'LOAN_DISBURSEMENT',
  'COLLECTION_RECEIPT',
  'UPCOMING_EMI',
  'OVERDUE_EMI'
]);

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function safeText(value,max=256) {
  if (typeof value !== 'string' ||
      !value.trim() ||
      value.length>max ||
      /[\x00-\x1f\x7f]/.test(value)) {
    throw Error('NOTIFICATION_TEXT_INVALID');
  }
  return value.trim();
}

function dateOnly(value) {
  if (typeof value !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw Error('NOTIFICATION_BUSINESS_DATE_INVALID');
  }

  const d=new Date(value+'T00:00:00.000Z');

  if (!Number.isFinite(d.getTime()) ||
      d.toISOString().slice(0,10)!==value) {
    throw Error('NOTIFICATION_BUSINESS_DATE_INVALID');
  }

  return value;
}

function paise(value) {
  if (typeof value==='number' &&
      !Number.isSafeInteger(value)) {
    throw Error('NOTIFICATION_AMOUNT_INVALID');
  }

  if (!['string','number','bigint'].includes(typeof value) ||
      !/^(0|[1-9]\d{0,18})$/.test(String(value)) ||
      BigInt(value)>9223372036854775807n) {
    throw Error('NOTIFICATION_AMOUNT_INVALID');
  }

  return String(value);
}

function formatMoney(value) {
  const n=BigInt(paise(value));

  return '₹'+
    new Intl.NumberFormat('en-IN').format(n/100n)+
    '.'+String(n%100n).padStart(2,'0');
}

function formatDate(value) {
  const d=dateOnly(value);
  return d.slice(8,10)+'-'+d.slice(5,7)+'-'+d.slice(0,4);
}

/*
 * Accepts committed server financial evidence only.
 * Never use public request amounts or fabricated dates.
 * No financial operation is performed by this module.
 */

function readReminderDetails(input) {
  const keys=[
    'emiNumber',
    'emiAmountPaise',
    'lateFeePaise',
    'configuredLateFeePaise'
  ];

  if (keys.every(key=>input[key]===undefined)) {
    // Original queued events have no financial fee evidence.
    // Never invent missing historical late fees.
    return null;
  }

  if (!['UPCOMING_EMI','OVERDUE_EMI'].includes(input.type)) {
    throw Error('NOTIFICATION_REMINDER_TYPE_INVALID');
  }

  const emiNumber=input.emiNumber;

  if (!Number.isSafeInteger(emiNumber) || emiNumber<=0 ||
      !safeText(input.sourceReference).endsWith(':EMI:'+emiNumber)) {
    throw Error('NOTIFICATION_REMINDER_EMI_INVALID');
  }

  const emiAmountPaise=paise(input.emiAmountPaise);
  const lateFeePaise=paise(input.lateFeePaise);
  const configuredLateFeePaise=paise(input.configuredLateFeePaise);

  const expected=input.type==='OVERDUE_EMI'
    ? paise(BigInt(emiAmountPaise)+BigInt(lateFeePaise))
    : emiAmountPaise;

  if (paise(input.amountPaise)!==expected) {
    throw Error('NOTIFICATION_REMINDER_TOTAL_MISMATCH');
  }

  return Object.freeze({
    emiNumber,
    emiAmountPaise,
    lateFeePaise,
    configuredLateFeePaise
  });
}

function buildFinancialEvent(input) {
  if (!input || !TYPES.slice(1).includes(input.type)) {
    throw Error('NOTIFICATION_EVENT_TYPE_INVALID');
  }

  const tenant=[
    input.ownerId,input.businessId,input.branchId
  ];

  if (!tenant.every(x=>UUID.test(x || ''))) {
    throw Error('NOTIFICATION_SCOPE_INVALID');
  }

  if (!/^PAISA-CUS-\d{6}$/.test(input.customerId || '') ||
      input.customerId==='PAISA-CUS-000000') {
    throw Error('NOTIFICATION_CUSTOMER_INVALID');
  }

  const reference=safeText(input.sourceReference);
  const businessDate=dateOnly(input.businessDate);
  const amount=paise(input.amountPaise);
  const revision=paise(input.preferenceRevision);

  if (revision==='0') {
    throw Error('NOTIFICATION_REVISION_INVALID');
  }

  const reminder=[
    'UPCOMING_EMI','OVERDUE_EMI'
  ].includes(input.type);

  const payload={
    schemaVersion:1
  };

  if (input.type==='LOAN_DISBURSEMENT') {
    payload.disbursedAmountPaise=paise(input.disbursedAmountPaise);

    if (BigInt(payload.disbursedAmountPaise)>BigInt(amount)) {
      throw Error('NOTIFICATION_DISBURSEMENT_INVALID');
    }
  }

  if (input.type==='COLLECTION_RECEIPT' || reminder) {
    payload.loanNumber=safeText(input.loanNumber);
  }

  if (reminder) {
    payload.reminderDate=dateOnly(input.reminderDate);
    const details=readReminderDetails(input);
    if (details) Object.assign(payload,details);
  }

  if (input.type==='UPCOMING_EMI' &&
      businessDate < payload.reminderDate) {
    throw Error('NOTIFICATION_REMINDER_DATE_INVALID');
  }

  if (input.type==='OVERDUE_EMI' &&
      businessDate >= payload.reminderDate) {
    throw Error('NOTIFICATION_OVERDUE_DATE_INVALID');
  }

  const identity=[
    ...tenant.map(x=>x.toLowerCase()),
    input.customerId,
    input.type,
    reference
  ];

  if (reminder) {
    identity.push(payload.reminderDate);
  }

  const key=crypto.createHash('sha256')
    .update(JSON.stringify(identity))
    .digest('hex');

  return Object.freeze({
    owner_id:tenant[0].toLowerCase(),
    business_id:tenant[1].toLowerCase(),
    branch_id:tenant[2].toLowerCase(),
    customer_id:input.customerId,
    notification_type:input.type,
    source_reference:reference,
    business_date:businessDate,
    amount_paise:amount,
    preference_revision:revision,
    event_key:key,
    provider_idempotency_key:key,
    event_payload:Object.freeze(payload)
  });
}

module.exports=Object.freeze({
  TYPES,
  safeText,
  dateOnly,
  paise,
  formatMoney,
  formatDate,
  readReminderDetails,
  buildFinancialEvent
});