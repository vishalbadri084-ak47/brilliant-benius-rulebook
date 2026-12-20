/**
 * Google Sheet lead store, free, no OAuth.
 * 1. Make a Sheet with a header row: id, created_at, name, phone, language,
 *    course, stage, callback, escalated, rules, source.
 * 2. Extensions > Apps Script, paste this, Deploy > New deployment > Web app,
 *    Execute as me, access: anyone. Copy the URL into SHEET_WEBHOOK.
 */
function doPost(e) {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
  var lead = JSON.parse(e.postData.contents);
  var rows = sheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (rows[i][0] === lead.id) {
      sheet.getRange(i + 1, 1, 1, 11).setValues([[
        lead.id, lead.createdAt, lead.name || '', lead.phone, lead.language,
        lead.courseInterest || '', lead.stage, lead.bookedSlotLabel || '',
        lead.escalated ? 'yes' : 'no', (lead.escalationRules || []).join(' '), lead.source
      ]]);
      return ContentService.createTextOutput('updated');
    }
  }
  sheet.appendRow([
    lead.id, lead.createdAt, lead.name || '', lead.phone, lead.language,
    lead.courseInterest || '', lead.stage, lead.bookedSlotLabel || '',
    lead.escalated ? 'yes' : 'no', (lead.escalationRules || []).join(' '), lead.source
  ]);
  return ContentService.createTextOutput('ok');
}
