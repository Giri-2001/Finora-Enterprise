'use strict';

const fs=require('node:fs');
const crypto=require('node:crypto');

const {
  TYPES,safeText,formatMoney,formatDate,readReminderDetails
}=require('./paisaruleNotificationEventContract.T7.cjs');

const {
  resolveRecipient
}=require('./paisaruleNotificationCustomerBinding.T7.cjs');

const LOGO_HASH=
  'AFC4649D3B70692026554C497DF5A12BE4E54462CBC0EED0E5A4222BE43C7013';

const CID='paisarule-official-brand';

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g,c=>({
    '&':'&amp;',
    '<':'&lt;',
    '>':'&gt;',
    '"':'&quot;',
    "'":'&#39;'
  })[c]);
}

function loadBrandAttachment(path) {
  const bytes=fs.readFileSync(path);
  const hash=crypto.createHash('sha256')
    .update(bytes).digest('hex').toUpperCase();

  if (hash!==LOGO_HASH) {
    throw Error('NOTIFICATION_BRAND_MISMATCH');
  }

  return Object.freeze({
    filename:'paisarule_official_brand.png',
    content:bytes.toString('base64'),
    content_type:'image/png',
    content_id:CID
  });
}

function createTemplates({logoPath}) {
  const attachment=loadBrandAttachment(logoPath);

  function render({event,customer,preference,business}) {
    if (!event || !TYPES.includes(event.notification_type)) {
      throw Error('NOTIFICATION_TEMPLATE_TYPE_INVALID');
    }

    if (!customer || customer.customerId!==event.customer_id) {
      throw Error('NOTIFICATION_CUSTOMER_MISMATCH');
    }

    const recipient=resolveRecipient(customer,preference);

    if (!recipient.allowed) {
      throw Error(recipient.reason);
    }

    const name=safeText(customer.customerName);
    const membership=safeText(customer.membershipNumber);
    const businessName=safeText(business.businessName);
    const branchName=safeText(business.branchName);

    let title,subject,message,accent,hero=null;
    const rows=[
      ['Membership Number',membership]
    ];

    const p=event.event_payload || {};
    const reminderType=['UPCOMING_EMI','OVERDUE_EMI']
      .includes(event.notification_type);
    const reminderData=reminderType ? readReminderDetails({
      ...p,
      type:event.notification_type,
      sourceReference:event.source_reference,
      amountPaise:event.amount_paise
    }) : null;

    switch(event.notification_type) {
      case 'MEMBERSHIP_WELCOME':
        title='సభ్యత్వానికి స్వాగతం';
        subject='Paisarule | Membership Welcome';
        message='మీరు మా సంస్థలో సభ్యత్వం తీసుకున్నందుకు ధన్యవాదాలు. మీ నమోదిత వివరాలు క్రింద ఉన్నాయి.';
        accent='#087F5B';
        rows.push(
          ['Customer Name',name],
          ['Mobile Number',safeText(customer.mobileNumber,32)],
          ['Registered Email',recipient.email]
        );
        break;

      case 'LOAN_DISBURSEMENT':
        title='రుణం మంజూరు వివరాలు';
        subject='Paisarule | Loan Disbursement';
        message='మీ రుణానికి సంబంధించిన నమోదిత వివరాలు క్రింద ఉన్నాయి.';
        accent='#175CD3';
        hero=formatMoney(p.disbursedAmountPaise);
        rows.push(
          ['Loan Number',safeText(event.source_reference)],
          ['Loan Date',formatDate(event.business_date)],
          ['Loan Amount',formatMoney(event.amount_paise)],
          ['Disbursed Amount',hero]
        );
        break;

      case 'COLLECTION_RECEIPT':
        title='చెల్లింపు రసీదు';
        subject='Paisarule | Collection Receipt';
        message='మీ చెల్లింపు నమోదైంది. మీ రసీదు వివరాలు క్రింద ఉన్నాయి. ధన్యవాదాలు.';
        accent='#087F5B';
        hero=formatMoney(event.amount_paise);
        rows.push(
          ['Receipt Number',safeText(event.source_reference)],
          ['Loan Number',safeText(p.loanNumber)],
          ['Collection Date',formatDate(event.business_date)],
          ['Received Amount',hero]
        );
        break;

      case 'UPCOMING_EMI':
        title='రాబోయే వాయిదా సమాచారం';
        subject='Paisarule | Upcoming Payment Reminder';
        message='మీ తదుపరి వాయిదా గడువు సమీపిస్తోంది. చెల్లింపు వివరాలను పరిశీలించండి.';
        accent='#B7791F';
        hero=formatMoney(event.amount_paise);
        rows.push(
          ['Loan Number',safeText(p.loanNumber)],
          ...(reminderData ? [['EMI Number',String(reminderData.emiNumber).padStart(2,'0')]] : []),
          ['Due Date',formatDate(event.business_date)],
          ...(reminderData ? [
            ['Upcoming EMI',formatMoney(reminderData.emiAmountPaise)],
            ['Late Fee (if overdue)',formatMoney(reminderData.configuredLateFeePaise)],
            ['Currently Due',hero]
          ] : [['Due Amount',hero]])
        );
        break;

      case 'OVERDUE_EMI':
        title='గడువు ముగిసిన వాయిదా';
        subject='Paisarule | Overdue Payment Reminder';
        message='మీ వాయిదా గడువు ముగిసింది. చెల్లింపు వివరాల కోసం మీ సంస్థను సంప్రదించండి.';
        accent='#B42318';
        hero=formatMoney(event.amount_paise);
        rows.push(
          ['Loan Number',safeText(p.loanNumber)],
          ...(reminderData ? [['EMI Number',String(reminderData.emiNumber).padStart(2,'0')]] : []),
          ['Due Date',formatDate(event.business_date)],
          ...(reminderData ? [
            ['Overdue EMI',formatMoney(reminderData.emiAmountPaise)],
            ['Late Fee',formatMoney(reminderData.lateFeePaise)],
            ['Total Overdue',hero]
          ] : [['Overdue Amount',hero]])
        );
        break;
    }

    const esc=escapeHtml;

    const details=rows.map(([label,value])=>`
      <tr>
        <td style="padding:12px;color:#475467;border-bottom:1px solid #E4E7EC;vertical-align:top;font-size:${(event.notification_type === "MEMBERSHIP_WELCOME" || reminderType) ? 13 : 15}px;">
          ${esc(label)}
        </td>
        <td style="padding:12px;color:#101828;border-bottom:1px solid #E4E7EC;font-weight:700;font-size:${(event.notification_type === "MEMBERSHIP_WELCOME" || reminderType) ? 15 : 17}px;overflow-wrap:anywhere;">
          ${esc(value)}
        </td>
      </tr>`).join('');

    const html=`<!doctype html>
<html lang="te">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
</head>
<body style="margin:0;background:#F1F4F8;font-family:Arial,'Noto Sans Telugu',sans-serif;color:#101828;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0">
<tr>
<td align="center" style="padding:18px 10px;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:640px;background:#FFFFFF;border-radius:18px;overflow:hidden;border:1px solid #D0D5DD;">
<tr>
<td align="center" style="background:#101C34;padding:26px 18px;color:#FFFFFF;">
<img src="cid:${CID}" alt="Paisarule" width="76" style="display:block;margin:0 auto 14px;max-width:76px;height:auto;">
<div style="font-size:24px;letter-spacing:3px;font-weight:800;color:#F2D58A;">PAISARULE</div>
<div style="margin-top:12px;font-size:21px;font-weight:700;">${esc(businessName)}</div>
<div style="font-size:16px;margin-top:5px;color:#E2E8F0;">${esc(branchName)}</div>
</td>
</tr>
<tr>
<td style="padding:25px 20px;">
<div style="color:${accent};font-size:24px;font-weight:800;line-height:1.5;">${esc(title)}</div>
<p style="font-size:20px;line-height:1.7;">నమస్కారం ${esc(name)} గారు,</p>
<p style="font-size:19px;line-height:1.8;">${esc(message)}</p>
${hero?`<div style="background:#F4F7FB;border:1px solid #D0D5DD;border-radius:12px;padding:22px 12px;text-align:center;font-size:34px;font-weight:800;color:${accent};overflow-wrap:anywhere;">${esc(hero)}</div>`:''}
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:18px;table-layout:fixed;">
${details}
</table>
<p style="font-size:18px;line-height:1.7;margin-top:24px;">ధన్యవాదాలు,<br>${esc(businessName)}</p>
</td>
</tr>
<tr>
<td align="center" style="padding:18px;background:#F8FAFC;border-top:1px solid #E4E7EC;color:#475467;font-size:14px;line-height:1.7;">
Powered by PAISARULE<br>
ఇది మీ నమోదిత ఈమెయిల్‌కు పంపించే ఆటోమేటిక్ సమాచారం.
</td>
</tr>
</table>
</td>
</tr>
</table>
</body>
</html>`;

    const text=[
      'PAISARULE',
      businessName,
      branchName,
      title,
      '',
      'నమస్కారం '+name+' గారు,',
      message,
      '',
      ...rows.map(([k,v])=>k+': '+v),
      '',
      'ధన్యవాదాలు,',
      businessName
    ].join('\n');

    return Object.freeze({
      from:'PAISARULE <noreply@paisarule.com>',
      reply_to:'girish@paisarule.com',
      to:recipient.email,
      subject,
      text,
      html,
      attachments:[attachment]
    });
  }

  return Object.freeze({render});
}

module.exports=Object.freeze({
  createTemplates,
  escapeHtml,
  loadBrandAttachment
});