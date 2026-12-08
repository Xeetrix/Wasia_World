/**
 * ============================================================================
 * Wasia World Master Backend — Google Apps Script (v3.0 — Supabase Hybrid Backup + 18 Tabs + 9 Drive Folders)
 * ============================================================================
 * নতুন হাইব্রিড আর্কিটেকচার (Supabase Primary + Google Sheet & Drive অটো-ব্যাকআপ):
 * - প্রাইমারি ডাটাবেস ও পাবলিক CDN হিসেবে Supabase (PostgreSQL + Storage) সুপার ফাস্ট চলে।
 * - এই Apps Script v3.0 ব্যাকগ্রাউন্ডে সব ১৮টি Google Sheet ট্যাব অটো-ব্যাকআপ রাখে,
 *   পাবলিক ছবি Google Drive-এ মিরর করে এবং প্রাইভেট ডকুমেন্ট (Students/Employees/Partners/Payments) সুরক্ষিত রাখে।
 *
 * বিদ্যমান শিট v3.0-এ আপগ্রেড করার নিয়ম (কোনো ডেটা হারাবে না!):
 * ১. এই পুরো কোডটি পেস্ট করে Save করুন।
 * ২. `upgradeDatabaseSchema` Run করুন (নতুন কলাম থাকলে সেফলি যোগ হবে)।
 * ৩. Deploy -> Manage deployments -> Edit (পেন্সিল আইকন) -> Version: New version -> Deploy।
 *    (এতে আপনার বিদ্যমান /exec URL অপরিবর্তিত থাকবে!)
 */

var SCRIPT_VERSION = '3.0';
var DEFAULT_BRAND_NAME = 'Wasia World';
var DEFAULT_DRIVE_ROOT_NAME = 'WasiaWorld_Drive';
var PUBLIC_BUNDLE_CACHE_KEY = 'ww_public_bundle_v30';
var PUBLIC_BUNDLE_CACHE_TTL_SEC = 60;

var TAB_SCHEMAS = {
  Settings: ['key', 'value', 'value_bn', 'category', 'updated_at'],
  Countries: [
    'slug',
    'name_en',
    'name_bn',
    'region',
    'visa_types',
    'processing_time',
    'tuition_or_fee_range',
    'intake_months',
    'short_summary_en',
    'short_summary_bn',
    'requirements_json',
    'faqs_json',
    'cover_image_url',
    'featured',
    'status',
    'updated_at',
    'visa_programs_json',
  ],
  Leads: [
    'lead_id',
    'created_at',
    'full_name',
    'phone',
    'email',
    'passport_no',
    'target_country',
    'visa_category',
    'education_or_profile',
    'source',
    'stage',
    'assigned_to',
    'next_followup_date',
    'notes',
    'updated_at',
    'notes_log_json',
    'partner_id',
    'partner_name',
    'contract_fee_bdt',
  ],
  Students: [
    'student_id',
    'lead_id',
    'full_name',
    'phone',
    'email',
    'passport_no',
    'target_country',
    'university_or_employer',
    'visa_type',
    'current_stage',
    'status_note_public',
    'drive_folder_id',
    'drive_folder_url',
    'documents_json',
    'counselor_email',
    'created_at',
    'updated_at',
    'checklist_json',
    'notes_log_json',
    'partner_id',
    'partner_name',
    'service_partner_id',
    'university_partner_id',
    'contract_fee_bdt',
  ],
  Partners: [
    'partner_id',
    'partner_type',
    'organization_name',
    'contact_person',
    'phone',
    'email',
    'country_focus',
    'service_scope',
    'business_model',
    'rate_or_commission',
    'payout_account',
    'portal_or_doc_url',
    'status',
    'notes',
    'created_at',
    'updated_at',
  ],
  PartnerLedger: [
    'entry_id',
    'entry_date',
    'partner_id',
    'partner_name',
    'partner_type',
    'linked_client_id',
    'linked_client_name',
    'direction',
    'amount_bdt',
    'payment_method',
    'transaction_id',
    'status',
    'verified_by',
    'notes',
    'created_at',
  ],
  Payments: [
    'receipt_no',
    'payment_date',
    'student_id',
    'student_name',
    'phone',
    'purpose',
    'amount_bdt',
    'payment_method',
    'transaction_id',
    'sender_account_or_bank',
    'slip_drive_url',
    'verified_by',
    'status',
    'notes',
    'created_at',
  ],
  Notices: [
    'notice_id',
    'title_en',
    'title_bn',
    'category',
    'publish_date',
    'summary_en',
    'summary_bn',
    'attachment_drive_url',
    'is_pinned',
    'status',
  ],
  Blogs: [
    'slug',
    'title_en',
    'title_bn',
    'category',
    'country_slug',
    'excerpt_en',
    'excerpt_bn',
    'content_en',
    'content_bn',
    'cover_image_url',
    'author_name',
    'published_at',
    'status',
  ],
  SuccessStories: [
    'id',
    'applicant_name',
    'country_name_en',
    'country_name_bn',
    'visa_type',
    'approval_days',
    'institution',
    'quote_en',
    'quote_bn',
    'grant_month',
    'status',
    'photo_url',
  ],
  Employees: [
    'employee_id',
    'full_name',
    'email',
    'phone',
    'role',
    'pin_hash',
    'department',
    'assigned_tasks_json',
    'doc_folder_url',
    'status',
    'joined_at',
    'permissions_json',
  ],
  Attendance: [
    'log_id',
    'date',
    'employee_id',
    'employee_name',
    'email',
    'check_in_time',
    'check_out_time',
    'status',
    'note',
  ],
  Marketing: [
    'post_id',
    'scheduled_date',
    'platform',
    'country_focus',
    'title',
    'caption_brief',
    'asset_drive_url',
    'assigned_to',
    'status',
    'published_link',
    'external_post_id',
    'publish_log',
  ],
  PushSubscribers: [
    'sub_id',
    'endpoint',
    'p256dh',
    'auth',
    'lang',
    'device_type',
    'status',
    'created_at',
  ],
  AuditLogs: [
    'audit_id',
    'actor_email',
    'actor_name',
    'action',
    'target',
    'summary',
    'created_at',
  ],
  AiTasks: [
    'id',
    'created_at',
    'assigned_agent',
    'department',
    'triggered_by',
    'input_summary',
    'output_json',
    'status',
    'approval_status',
    'tokens_or_cost_note',
  ],
  CallingQueue: [
    'id',
    'date',
    'lead_id',
    'client_name',
    'phone',
    'visa_type',
    'country',
    'assigned_human_agent',
    'ai_call_script',
    'call_status',
    'call_notes',
    'updated_at',
  ],
  AiKnowledgeBase: [
    'id',
    'category',
    'country_or_region',
    'visa_type',
    'title',
    'content',
    'last_verified_at',
    'is_active',
  ],
};

var DRIVE_BUCKET_CONFIG = {
  logos: { prop: 'DRIVE_FOLDER_LOGOS', label: 'Logos & Branding', isPublic: true },
  countries: { prop: 'DRIVE_FOLDER_COUNTRIES', label: 'Countries & Visas', isPublic: true },
  blogs: { prop: 'DRIVE_FOLDER_BLOGS', label: 'Blog Covers', isPublic: true },
  stories: { prop: 'DRIVE_FOLDER_STORIES', label: 'Success Stories', isPublic: true },
  notices: { prop: 'DRIVE_FOLDER_NOTICES', label: 'Notices & Circulars', isPublic: true },
  marketing: { prop: 'DRIVE_FOLDER_MARKETING', label: 'Marketing', isPublic: true },
  students: { prop: 'DRIVE_FOLDER_STUDENTS', label: 'Students', isPublic: false },
  employees: { prop: 'DRIVE_FOLDER_EMPLOYEES', label: 'Employee Docs', isPublic: false },
  partners: { prop: 'DRIVE_FOLDER_PARTNERS', label: 'Partners & B2B Agreements', isPublic: false },
};

var ALLOWED_PAYMENT_METHODS = ['bKash', 'Bank Transfer'];
var ALLOWED_PUBLIC_IMAGE_MIMES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
];

function clearPublicBundleCache_() {
  try {
    CacheService.getScriptCache().remove(PUBLIC_BUNDLE_CACHE_KEY);
  } catch (err) {
    Logger.log('Cache clear skipped: ' + err);
  }
}

function trySetPublicViewSharing_(driveItem) {
  try {
    driveItem.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    return true;
  } catch (err) {
    Logger.log('Sharing update warning: ' + err);
    return false;
  }
}

/**
 * ১-ক্লিক ফ্রেশ সেটআপ (নতুন Google অ্যাকাউন্টের জন্য):
 * সব ১৫টি ডাটাবেজ ট্যাব + ৯টি WasiaWorld_Drive ফোল্ডার (পাবলিক শেয়ারিংসহ) একসাথে তৈরি করে।
 */
function setupWasiaWorldFreshBackend() {
  upgradeDatabaseSchema();
  setupDriveFolders();
  clearPublicBundleCache_();
  checkBackendSetup();
  Logger.log('Wasia World Fresh Backend (v' + SCRIPT_VERSION + ') setup completed successfully!');
}

/**
 * নিরাপদ নন-ডেস্ট্রাকটিভ আপগ্রেড: বিদ্যমান শিটের কোনো রো না মুছেই
 * শুধু অনুপস্থিত ট্যাব ও নতুন কলাম শেষে যোগ করে এবং ফোন/সেটিংস সেল Plain Text (@) ফরম্যাট করে।
 */
function upgradeDatabaseSchema() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();

  Object.keys(TAB_SCHEMAS).forEach(function (tabName) {
    var desiredHeaders = TAB_SCHEMAS[tabName];
    var sheet = ss.getSheetByName(tabName);
    if (!sheet) {
      sheet = ss.insertSheet(tabName);
      sheet.getRange(1, 1, 1, desiredHeaders.length).setValues([desiredHeaders]);
      sheet.setFrozenRows(1);
      if (tabName === 'Settings') {
        sheet.getRange('B:C').setNumberFormat('@');
      }
      Logger.log('Created new tab: ' + tabName);
      return;
    }

    var lastCol = Math.max(sheet.getLastColumn(), 1);
    var currentHeaders = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) {
      return String(h || '').trim();
    });

    if (!currentHeaders[0]) {
      sheet.getRange(1, 1, 1, desiredHeaders.length).setValues([desiredHeaders]);
      sheet.setFrozenRows(1);
      return;
    }

    desiredHeaders.forEach(function (colName) {
      if (currentHeaders.indexOf(colName) === -1) {
        currentHeaders.push(colName);
        sheet.getRange(1, currentHeaders.length).setValue(colName);
        Logger.log('Appended column ' + colName + ' to ' + tabName);
      }
    });

    if (tabName === 'Settings') {
      sheet.getRange('B:C').setNumberFormat('@');
    } else {
      currentHeaders.forEach(function (h, idx) {
        if (h === 'phone' || h === 'whatsapp_number' || h === 'passport_no') {
          sheet.getRange(1, idx + 1, sheet.getMaxRows(), 1).setNumberFormat('@');
        }
      });
    }
  });

  // Remove empty default Sheet1 if all 15 Wasia World tabs exist
  var defaultSheet = ss.getSheetByName('Sheet1');
  if (defaultSheet && ss.getSheets().length > 1 && defaultSheet.getLastRow() === 0) {
    try {
      ss.deleteSheet(defaultSheet);
    } catch (e) {
      // Ignore if sheet cannot be deleted
    }
  }

  SpreadsheetApp.flush();
  clearPublicBundleCache_();
  Logger.log('upgradeDatabaseSchema (v' + SCRIPT_VERSION + ') completed safely.');
}

function setupDatabaseTabs() {
  upgradeDatabaseSchema();
}

function getOrCreateDriveRootFolder_() {
  var props = PropertiesService.getScriptProperties();
  var rootId = props.getProperty('DRIVE_ROOT_FOLDER_ID');
  if (rootId) {
    try {
      return DriveApp.getFolderById(rootId);
    } catch (err) {
      // Fall through and resolve by name
    }
  }
  var preferred = DriveApp.getFoldersByName(DEFAULT_DRIVE_ROOT_NAME);
  if (preferred.hasNext()) {
    var existingNew = preferred.next();
    props.setProperty('DRIVE_ROOT_FOLDER_ID', existingNew.getId());
    return existingNew;
  }
  var legacy = DriveApp.getFoldersByName('VisaConsultancy_Drive');
  if (legacy.hasNext()) {
    var existingLegacy = legacy.next();
    props.setProperty('DRIVE_ROOT_FOLDER_ID', existingLegacy.getId());
    return existingLegacy;
  }
  var created = DriveApp.createFolder(DEFAULT_DRIVE_ROOT_NAME);
  props.setProperty('DRIVE_ROOT_FOLDER_ID', created.getId());
  return created;
}

function setupDriveFolders() {
  var props = PropertiesService.getScriptProperties();
  var root = getOrCreateDriveRootFolder_();

  Object.keys(DRIVE_BUCKET_CONFIG).forEach(function (bucketKey) {
    var cfg = DRIVE_BUCKET_CONFIG[bucketKey];
    var folder = null;
    var existingId = props.getProperty(cfg.prop);
    if (existingId) {
      try {
        folder = DriveApp.getFolderById(existingId);
      } catch (e) {
        folder = null;
      }
    }
    if (!folder) {
      var iter = root.getFoldersByName(cfg.label);
      folder = iter.hasNext() ? iter.next() : root.createFolder(cfg.label);
    }
    if (cfg.isPublic) {
      trySetPublicViewSharing_(folder);
    }
    props.setProperty(cfg.prop, folder.getId());
    Logger.log(cfg.prop + ' (' + cfg.label + '): ' + folder.getId());
  });
}

function buildSchemaAudit_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var report = [];
  Object.keys(TAB_SCHEMAS).forEach(function (tabName) {
    var expected = TAB_SCHEMAS[tabName];
    var sheet = ss.getSheetByName(tabName);
    if (!sheet) {
      report.push({
        tab: tabName,
        exists: false,
        rowCount: 0,
        expectedCount: expected.length,
        missingColumns: expected.slice(),
      });
      return;
    }
    var lastCol = Math.max(sheet.getLastColumn(), 1);
    var headers =
      sheet.getLastRow() >= 1
        ? sheet
            .getRange(1, 1, 1, lastCol)
            .getValues()[0]
            .map(function (h) {
              return String(h || '').trim();
            })
        : [];
    var missing = expected.filter(function (col) {
      return headers.indexOf(col) === -1;
    });
    report.push({
      tab: tabName,
      exists: true,
      rowCount: Math.max(0, sheet.getLastRow() - 1),
      expectedCount: expected.length,
      missingColumns: missing,
    });
  });
  return report;
}

function buildStorageAudit_() {
  var props = PropertiesService.getScriptProperties();
  var rootId = props.getProperty('DRIVE_ROOT_FOLDER_ID') || '';
  var rootAccessible = false;
  var rootName = '';
  if (rootId) {
    try {
      var rf = DriveApp.getFolderById(rootId);
      rootAccessible = true;
      rootName = rf.getName();
    } catch (e) {
      rootAccessible = false;
    }
  }

  var buckets = [];
  Object.keys(DRIVE_BUCKET_CONFIG).forEach(function (bucketKey) {
    var cfg = DRIVE_BUCKET_CONFIG[bucketKey];
    var fid = props.getProperty(cfg.prop) || '';
    var accessible = false;
    var publicAccessOk = !cfg.isPublic;
    if (fid) {
      try {
        var folder = DriveApp.getFolderById(fid);
        accessible = true;
        if (cfg.isPublic) {
          var access = folder.getSharingAccess();
          publicAccessOk =
            access === DriveApp.Access.ANYONE_WITH_LINK || access === DriveApp.Access.ANYONE;
        }
      } catch (e) {
        accessible = false;
        publicAccessOk = false;
      }
    }
    buckets.push({
      key: bucketKey,
      label: cfg.label,
      isPublic: cfg.isPublic,
      configured: Boolean(fid),
      accessible: accessible,
      publicAccessOk: publicAccessOk,
    });
  });

  return {
    rootConfigured: Boolean(rootId),
    rootAccessible: rootAccessible,
    rootName: rootName || DEFAULT_DRIVE_ROOT_NAME,
    buckets: buckets,
  };
}

function checkBackendSetup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var secretInfo = getConfiguredSecretInfo_();
  Logger.log('Brand: ' + DEFAULT_BRAND_NAME);
  Logger.log('Spreadsheet: ' + ss.getName());
  Logger.log('Script Version: ' + SCRIPT_VERSION);
  Logger.log(
    'Secret Configured: ' +
      secretInfo.configured +
      (secretInfo.propertyName
        ? ' (via ' + secretInfo.propertyName + ')'
        : ' (MISSING — set APPS_SCRIPT_SECRET in Script Properties!)')
  );
  var schema = buildSchemaAudit_();
  schema.forEach(function (t) {
    Logger.log(
      'Tab ' +
        t.tab +
        ': ' +
        (t.exists ? t.rowCount + ' rows' : 'MISSING') +
        (t.missingColumns.length ? ' | Missing cols: ' + t.missingColumns.join(', ') : ' | Schema OK')
    );
  });
  var storage = buildStorageAudit_();
  Logger.log('Drive Root (' + storage.rootName + '): ' + (storage.rootAccessible ? 'OK' : 'NOT SET'));
  storage.buckets.forEach(function (b) {
    Logger.log(
      'Drive [' +
        b.label +
        ']: ' +
        (b.accessible ? 'OK' : 'MISSING') +
        (b.isPublic ? (b.publicAccessOk ? ' (Public View OK)' : ' (NEEDS PUBLIC SHARING)') : ' (Private)')
    );
  });
}

function getConfiguredSecretInfo_() {
  var props = PropertiesService.getScriptProperties();
  var appsSecret = String(props.getProperty('APPS_SCRIPT_SECRET') || '').trim();
  if (appsSecret) {
    return { configured: true, propertyName: 'APPS_SCRIPT_SECRET', value: appsSecret };
  }
  var apiSecret = String(props.getProperty('API_SECRET') || '').trim();
  if (apiSecret) {
    return { configured: true, propertyName: 'API_SECRET', value: apiSecret };
  }
  return { configured: false, propertyName: '', value: '' };
}

function verifySecret_(secret) {
  var info = getConfiguredSecretInfo_();
  if (!info.configured) return false;
  var provided = String(secret || '').trim();
  return provided.length > 0 && provided === info.value;
}

function jsonResponse_(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(
    ContentService.MimeType.JSON
  );
}

function getOrCreateSheet_(tabName) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(tabName);
  if (!sheet && TAB_SCHEMAS[tabName]) {
    sheet = ss.insertSheet(tabName);
    var headers = TAB_SCHEMAS[tabName];
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
    if (tabName === 'Settings') {
      sheet.getRange('B:C').setNumberFormat('@');
    }
  }
  return sheet;
}

function readSheetObjects_(tabName) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(tabName);
  if (!sheet || sheet.getLastRow() < 2) return [];
  var values = sheet.getDataRange().getValues();
  var headers = values[0].map(function (h) {
    return String(h || '').trim();
  });
  var rows = [];
  for (var i = 1; i < values.length; i++) {
    var obj = {};
    var nonEmpty = false;
    for (var j = 0; j < headers.length; j++) {
      if (!headers[j]) continue;
      var val = values[i][j];
      if (val !== '' && val !== null && val !== undefined) nonEmpty = true;
      obj[headers[j]] = val instanceof Date ? val.toISOString() : val;
    }
    if (nonEmpty) rows.push(obj);
  }
  return rows;
}

function safeCellValue_(v, forceText) {
  if (v === undefined || v === null) return '';
  if (typeof v === 'object') return JSON.stringify(v);
  var str = String(v);
  if (forceText || /^[=+\-@]/.test(str)) {
    return str;
  }
  return v;
}

function saveSettingsBatch_(entries, now) {
  var sheet = getOrCreateSheet_('Settings');
  var headers = ['key', 'value', 'value_bn', 'category', 'updated_at'];

  if (sheet.getLastRow() < 1) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
  } else {
    var existingHeaders = sheet
      .getRange(1, 1, 1, Math.max(sheet.getLastColumn(), headers.length))
      .getValues()[0]
      .map(function (h) {
        return String(h || '').trim();
      });
    headers.forEach(function (colName, idx) {
      if (existingHeaders[idx] !== colName && existingHeaders.indexOf(colName) === -1) {
        sheet.getRange(1, existingHeaders.length + 1).setValue(colName);
        existingHeaders.push(colName);
      }
    });
    headers = sheet
      .getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 5))
      .getValues()[0]
      .map(function (h) {
        return String(h || '').trim();
      });
  }

  var keyCol = headers.indexOf('key');
  if (keyCol === -1) keyCol = 0;

  var existingRows = sheet.getLastRow() > 1 ? sheet.getDataRange().getValues().slice(1) : [];
  var rowMap = {};
  var orderedKeys = [];

  existingRows.forEach(function (row) {
    var k = String(row[keyCol] || '').trim();
    if (!k) return;
    if (!rowMap[k]) orderedKeys.push(k);
    var obj = {};
    headers.forEach(function (h, idx) {
      obj[h] = row[idx] !== undefined && row[idx] !== null ? String(row[idx]) : '';
    });
    rowMap[k] = obj;
  });

  entries.forEach(function (entry) {
    var k = String(entry.key || '').trim();
    if (!k) return;
    if (!rowMap[k]) orderedKeys.push(k);
    rowMap[k] = {
      key: k,
      value: entry.value !== undefined && entry.value !== null ? String(entry.value) : '',
      value_bn: entry.value_bn !== undefined && entry.value_bn !== null ? String(entry.value_bn) : '',
      category: entry.category ? String(entry.category) : 'general',
      updated_at: now,
    };
  });

  var outputMatrix = orderedKeys.map(function (k) {
    var rec = rowMap[k];
    return headers.map(function (h) {
      return safeCellValue_(rec[h], true);
    });
  });

  if (outputMatrix.length > 0) {
    var targetRange = sheet.getRange(2, 1, outputMatrix.length, headers.length);
    targetRange.setNumberFormat('@');
    targetRange.setValues(outputMatrix);
  }
  SpreadsheetApp.flush();
  clearPublicBundleCache_();
  return outputMatrix.length;
}

function upsertRow_(tabName, idKey, record) {
  var sheet = getOrCreateSheet_(tabName);
  if (!sheet) throw new Error('Sheet not found: ' + tabName);

  var lastCol = Math.max(sheet.getLastColumn(), 1);
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) {
    return String(h || '').trim();
  });

  var schemaHeaders = TAB_SCHEMAS[tabName] || headers;
  schemaHeaders.forEach(function (colName) {
    if (headers.indexOf(colName) === -1) {
      headers.push(colName);
      sheet.getRange(1, headers.length).setValue(colName);
    }
  });

  var values = sheet.getDataRange().getValues();
  var idCol = headers.indexOf(idKey);
  var targetRow = -1;

  if (idCol >= 0 && record[idKey] !== undefined && record[idKey] !== '') {
    for (var i = 1; i < values.length; i++) {
      if (String(values[i][idCol]).trim() === String(record[idKey]).trim()) {
        targetRow = i + 1;
        break;
      }
    }
  }

  var rowValues = headers.map(function (h) {
    var isTextCol =
      tabName === 'Settings' || h === 'phone' || h === 'whatsapp_number' || h === 'passport_no';
    return safeCellValue_(record[h], isTextCol);
  });

  var writeRowIndex = targetRow > 0 ? targetRow : sheet.getLastRow() + 1;
  var range = sheet.getRange(writeRowIndex, 1, 1, headers.length);
  if (tabName === 'Settings') {
    range.setNumberFormat('@');
  } else {
    headers.forEach(function (h, colIdx) {
      if (h === 'phone' || h === 'whatsapp_number' || h === 'passport_no') {
        sheet.getRange(writeRowIndex, colIdx + 1).setNumberFormat('@');
      }
    });
  }
  range.setValues([rowValues]);
  SpreadsheetApp.flush();
  if (
    tabName === 'Settings' ||
    tabName === 'Countries' ||
    tabName === 'Notices' ||
    tabName === 'Blogs' ||
    tabName === 'SuccessStories'
  ) {
    clearPublicBundleCache_();
  }
  return record;
}

function deleteRow_(tabName, idKey, idValue) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(tabName);
  if (!sheet || sheet.getLastRow() < 2) return false;
  var values = sheet.getDataRange().getValues();
  var headers = values[0].map(function (h) {
    return String(h || '').trim();
  });
  var idCol = headers.indexOf(idKey);
  if (idCol === -1) return false;

  for (var i = values.length - 1; i >= 1; i--) {
    if (String(values[i][idCol]).trim() === String(idValue).trim()) {
      sheet.deleteRow(i + 1);
      SpreadsheetApp.flush();
      clearPublicBundleCache_();
      return true;
    }
  }
  return false;
}

/**
 * Verifies that a Drive file lives inside one of the 6 PUBLIC website media folders
 * (checks up to 3 parent levels to support per-country subfolders like Countries/<slug>/).
 * Strictly blocks private Student, Employee, and Partner folders.
 */
function isFileInsidePublicMediaBucket_(file) {
  var props = PropertiesService.getScriptProperties();
  var allowedPublicFolderIds = {};
  Object.keys(DRIVE_BUCKET_CONFIG).forEach(function (k) {
    var cfg = DRIVE_BUCKET_CONFIG[k];
    if (cfg.isPublic) {
      var fid = props.getProperty(cfg.prop);
      if (fid) allowedPublicFolderIds[fid] = true;
    }
  });

  var queue = [];
  var parents = file.getParents();
  while (parents.hasNext()) {
    queue.push({ folder: parents.next(), depth: 1 });
  }

  while (queue.length > 0) {
    var node = queue.shift();
    var id = node.folder.getId();
    if (allowedPublicFolderIds[id]) return true;
    if (node.depth < 3) {
      var gp = node.folder.getParents();
      while (gp.hasNext()) {
        queue.push({ folder: gp.next(), depth: node.depth + 1 });
      }
    }
  }
  return false;
}

function dispatchAutomation_(eventName, payload) {
  var props = PropertiesService.getScriptProperties();
  var adminEmail = props.getProperty('ADMIN_ALERT_EMAIL');
  var webhookUrl = props.getProperty('WEBHOOK_URL');

  if (adminEmail) {
    try {
      var subject = '[' + DEFAULT_BRAND_NAME + ' CRM] ' + eventName;
      var body = 'Event: ' + eventName + '\n\n' + JSON.stringify(payload, null, 2);
      MailApp.sendEmail(adminEmail, subject, body);
    } catch (err) {
      Logger.log('MailApp admin error: ' + err);
    }
  }

  if (eventName === 'visa.approved' && payload.email) {
    try {
      MailApp.sendEmail(
        payload.email,
        'Congratulations! Your Visa Has Been Approved — ' + DEFAULT_BRAND_NAME,
        'Dear ' +
          (payload.full_name || 'Applicant') +
          ',\n\nCongratulations! Your visa application for ' +
          (payload.target_country || '') +
          ' has been marked as Visa Approved. Our team will contact you shortly for pre-departure briefing.\n\nWarm regards,\n' +
          DEFAULT_BRAND_NAME +
          ' — Admissions & Visa Team'
      );
    } catch (err) {
      Logger.log('MailApp applicant error: ' + err);
    }
  }

  if (webhookUrl) {
    try {
      UrlFetchApp.fetch(webhookUrl, {
        method: 'post',
        contentType: 'application/json',
        payload: JSON.stringify({
          event: eventName,
          timestamp: new Date().toISOString(),
          data: payload,
        }),
        muteHttpExceptions: true,
      });
    } catch (err) {
      Logger.log('Webhook error: ' + err);
    }
  }
}

function doGet(e) {
  var params = (e && e.parameter) || {};
  var resource = params.resource || 'public_bundle';

  // Health probe: safe summary for unauthenticated probes; full schema + storage audit when authorized
  if (resource === 'health') {
    try {
      var ss = SpreadsheetApp.getActiveSpreadsheet();
      var secretInfo = getConfiguredSecretInfo_();
      var isAuth = verifySecret_(params.secret);
      var tabCounts = {};
      Object.keys(TAB_SCHEMAS).forEach(function (tabName) {
        var sh = ss.getSheetByName(tabName);
        tabCounts[tabName] = sh ? Math.max(0, sh.getLastRow() - 1) : -1;
      });
      var payload = {
        version: SCRIPT_VERSION,
        spreadsheetName: ss.getName(),
        secretConfigured: secretInfo.configured,
        secretPropertyName: secretInfo.propertyName || null,
        secretAuthorized: isAuth,
        tabCounts: tabCounts,
      };
      if (isAuth) {
        payload.schemaAudit = buildSchemaAudit_();
        payload.storageAudit = buildStorageAudit_();
      }
      return jsonResponse_({ ok: true, data: payload });
    } catch (err) {
      return jsonResponse_({ ok: false, error: String(err) });
    }
  }

  if (!verifySecret_(params.secret)) {
    var info = getConfiguredSecretInfo_();
    return jsonResponse_({
      ok: false,
      error: info.configured
        ? 'Unauthorized: secret mismatch (Script Properties has ' + info.propertyName + ').'
        : 'Unauthorized: APPS_SCRIPT_SECRET is not set in Apps Script -> Project Settings -> Script Properties.',
    });
  }

  try {
    if (resource === 'public_bundle') {
      var cache = CacheService.getScriptCache();
      var bypassCache = params.fresh === '1';
      if (!bypassCache) {
        var cachedJson = cache.get(PUBLIC_BUNDLE_CACHE_KEY);
        if (cachedJson) {
          return ContentService.createTextOutput(cachedJson).setMimeType(
            ContentService.MimeType.JSON
          );
        }
      }
      var bundleResponse = JSON.stringify({
        ok: true,
        data: {
          settings: readSheetObjects_('Settings'),
          countries: readSheetObjects_('Countries'),
          notices: readSheetObjects_('Notices'),
          blogs: readSheetObjects_('Blogs'),
          successStories: readSheetObjects_('SuccessStories'),
        },
      });
      if (bundleResponse.length < 95000) {
        try {
          cache.put(PUBLIC_BUNDLE_CACHE_KEY, bundleResponse, PUBLIC_BUNDLE_CACHE_TTL_SEC);
        } catch (cacheErr) {
          // Ignore cache write limits
        }
      }
      return ContentService.createTextOutput(bundleResponse).setMimeType(
        ContentService.MimeType.JSON
      );
    }

    if (resource === 'media_file') {
      var fileId = String(params.id || '').trim();
      if (!/^[a-zA-Z0-9_-]{10,100}$/.test(fileId)) {
        return jsonResponse_({ ok: false, error: 'Invalid file ID.' });
      }
      var file = DriveApp.getFileById(fileId);
      if (!isFileInsidePublicMediaBucket_(file)) {
        return jsonResponse_({ ok: false, error: 'Access denied: file is not in a public media folder.' });
      }
      var mimeType = String(file.getMimeType() || '').toLowerCase();
      if (ALLOWED_PUBLIC_IMAGE_MIMES.indexOf(mimeType) === -1) {
        return jsonResponse_({ ok: false, error: 'Unsupported media type.' });
      }
      if (file.getSize() > 5.5 * 1024 * 1024) {
        return jsonResponse_({ ok: false, error: 'Image exceeds proxy size limit.' });
      }
      var base64 = Utilities.base64Encode(file.getBlob().getBytes());
      return jsonResponse_({
        ok: true,
        data: {
          fileId: fileId,
          fileName: file.getName(),
          mimeType: mimeType,
          base64Content: base64,
        },
      });
    }

    if (resource === 'admin_bundle' || resource === 'export_all_tabs') {
      return jsonResponse_({
        ok: true,
        scriptVersion: SCRIPT_VERSION,
        exportedAt: new Date().toISOString(),
        data: {
          settings: readSheetObjects_('Settings'),
          countries: readSheetObjects_('Countries'),
          leads: readSheetObjects_('Leads'),
          students: readSheetObjects_('Students'),
          partners: readSheetObjects_('Partners'),
          partnerLedger: readSheetObjects_('PartnerLedger'),
          payments: readSheetObjects_('Payments'),
          notices: readSheetObjects_('Notices'),
          blogs: readSheetObjects_('Blogs'),
          successStories: readSheetObjects_('SuccessStories'),
          employees: readSheetObjects_('Employees'),
          attendance: readSheetObjects_('Attendance'),
          marketing: readSheetObjects_('Marketing'),
          pushSubscribers: readSheetObjects_('PushSubscribers'),
          auditLogs: readSheetObjects_('AuditLogs'),
          aiTasks: readSheetObjects_('AiTasks'),
          callingQueue: readSheetObjects_('CallingQueue'),
          aiKnowledgeBase: readSheetObjects_('AiKnowledgeBase'),
        },
      });
    }

    if (resource === 'track') {
      var q = String(params.query || '').trim().toLowerCase();
      if (!q) return jsonResponse_({ ok: false, error: 'Query required' });
      var qDigits = q.replace(/\D/g, '');
      var students = readSheetObjects_('Students');
      var match = students.filter(function (s) {
        return (
          String(s.passport_no || '').trim().toLowerCase() === q ||
          String(s.student_id || '').trim().toLowerCase() === q ||
          (qDigits.length >= 6 && String(s.phone || '').replace(/\D/g, '').endsWith(qDigits))
        );
      })[0];
      if (!match) {
        var leads = readSheetObjects_('Leads');
        var leadMatch = leads.filter(function (l) {
          return (
            String(l.passport_no || '').trim().toLowerCase() === q ||
            String(l.lead_id || '').trim().toLowerCase() === q ||
            (qDigits.length >= 6 && String(l.phone || '').replace(/\D/g, '').endsWith(qDigits))
          );
        })[0];
        return jsonResponse_({ ok: true, data: leadMatch || null, source: 'lead' });
      }
      return jsonResponse_({ ok: true, data: match, source: 'student' });
    }

    if (TAB_SCHEMAS[resource]) {
      return jsonResponse_({ ok: true, data: readSheetObjects_(resource) });
    }

    return jsonResponse_({ ok: false, error: 'Unknown resource' });
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  try {
    var rawBody = (e && e.postData && e.postData.contents) || '{}';
    var body = JSON.parse(rawBody);
    var providedSecret = body.secret || (e && e.parameter && e.parameter.secret) || '';
    if (!verifySecret_(providedSecret)) {
      var info = getConfiguredSecretInfo_();
      return jsonResponse_({
        ok: false,
        error: info.configured
          ? 'Unauthorized: secret mismatch (Script Properties has ' + info.propertyName + ').'
          : 'Unauthorized: APPS_SCRIPT_SECRET is not set in Apps Script -> Project Settings -> Script Properties.',
      });
    }

    var action = body.action;
    var data = body.data || {};
    var now = new Date().toISOString();

    if (action === 'repair_schema_and_storage') {
      upgradeDatabaseSchema();
      setupDriveFolders();
      clearPublicBundleCache_();
      return jsonResponse_({
        ok: true,
        data: {
          version: SCRIPT_VERSION,
          spreadsheetName: SpreadsheetApp.getActiveSpreadsheet().getName(),
          schemaAudit: buildSchemaAudit_(),
          storageAudit: buildStorageAudit_(),
        },
      });
    }

    if (action === 'create_lead') {
      data.lead_id = data.lead_id || 'LD-' + new Date().getFullYear() + '-' + Math.floor(1000 + Math.random() * 9000);
      data.created_at = data.created_at || now;
      data.updated_at = now;
      data.stage = data.stage || 'New Lead';
      upsertRow_('Leads', 'lead_id', data);
      dispatchAutomation_('lead.created', data);
      return jsonResponse_({ ok: true, data: data });
    }

    if (action === 'upsert_lead') {
      data.updated_at = now;
      upsertRow_('Leads', 'lead_id', data);
      if (data.stage === 'Visa Approved') {
        dispatchAutomation_('visa.approved', data);
      }
      return jsonResponse_({ ok: true, data: data });
    }

    if (action === 'upsert_student') {
      data.updated_at = now;
      data.created_at = data.created_at || now;
      upsertRow_('Students', 'student_id', data);
      if (data.current_stage === 'Visa Approved') {
        dispatchAutomation_('visa.approved', data);
      }
      return jsonResponse_({ ok: true, data: data });
    }

    if (action === 'upsert_partner') {
      data.updated_at = now;
      data.created_at = data.created_at || now;
      upsertRow_('Partners', 'partner_id', data);
      return jsonResponse_({ ok: true, data: data });
    }

    if (action === 'upsert_partner_ledger') {
      if (data.status === 'Settled' && ALLOWED_PAYMENT_METHODS.indexOf(data.payment_method) === -1) {
        return jsonResponse_({
          ok: false,
          error: 'Cash settlements are disabled. Only bKash or Bank Transfer is permitted.',
        });
      }
      data.created_at = data.created_at || now;
      upsertRow_('PartnerLedger', 'entry_id', data);
      return jsonResponse_({ ok: true, data: data });
    }

    if (action === 'create_payment') {
      if (ALLOWED_PAYMENT_METHODS.indexOf(data.payment_method) === -1) {
        return jsonResponse_({
          ok: false,
          error: 'Cash payments are disabled. Only bKash or Bank Transfer is permitted.',
        });
      }
      if (!data.transaction_id) {
        return jsonResponse_({ ok: false, error: 'Transaction ID is required.' });
      }
      data.receipt_no =
        data.receipt_no || 'REC-' + new Date().getFullYear() + '-' + Math.floor(1000 + Math.random() * 9000);
      data.created_at = data.created_at || now;
      upsertRow_('Payments', 'receipt_no', data);
      return jsonResponse_({ ok: true, data: data });
    }

    if (action === 'save_settings') {
      var entries = Array.isArray(data) ? data : [];
      var savedCount = saveSettingsBatch_(entries, now);
      return jsonResponse_({ ok: true, count: savedCount });
    }

    if (action === 'upsert_country') {
      data.updated_at = now;
      upsertRow_('Countries', 'slug', data);
      return jsonResponse_({ ok: true, data: data });
    }

    if (action === 'upsert_notice') {
      upsertRow_('Notices', 'notice_id', data);
      return jsonResponse_({ ok: true, data: data });
    }

    if (action === 'upsert_blog') {
      upsertRow_('Blogs', 'slug', data);
      return jsonResponse_({ ok: true, data: data });
    }

    if (action === 'upsert_story') {
      upsertRow_('SuccessStories', 'id', data);
      return jsonResponse_({ ok: true, data: data });
    }

    if (action === 'upsert_employee') {
      upsertRow_('Employees', 'employee_id', data);
      return jsonResponse_({ ok: true, data: data });
    }

    if (action === 'log_attendance') {
      upsertRow_('Attendance', 'log_id', data);
      return jsonResponse_({ ok: true, data: data });
    }

    if (action === 'upsert_marketing') {
      upsertRow_('Marketing', 'post_id', data);
      return jsonResponse_({ ok: true, data: data });
    }

    if (action === 'upsert_push_subscriber') {
      upsertRow_('PushSubscribers', 'endpoint', data);
      return jsonResponse_({ ok: true, data: data });
    }

    if (action === 'log_audit') {
      upsertRow_('AuditLogs', 'audit_id', data);
      return jsonResponse_({ ok: true, data: data });
    }

    if (action === 'upsert_ai_task') {
      data.id = String(data.id || data.taskId || data.task_id || '').trim() || 'AIT-' + Date.now();
      data.created_at = data.created_at || now;
      upsertRow_('AiTasks', 'id', data);
      return jsonResponse_({ ok: true, data: data });
    }

    if (action === 'upsert_calling_queue') {
      data.id = data.id || 'CALL-' + Date.now();
      data.updated_at = now;
      upsertRow_('CallingQueue', 'id', data);
      return jsonResponse_({ ok: true, data: data });
    }

    if (action === 'upsert_ai_knowledge') {
      data.id = data.id || 'KB-' + Date.now();
      data.last_verified_at = data.last_verified_at || now;
      upsertRow_('AiKnowledgeBase', 'id', data);
      return jsonResponse_({ ok: true, data: data });
    }

    if (action === 'delete_row') {
      var allowedTabs = Object.keys(TAB_SCHEMAS);
      if (allowedTabs.indexOf(data.tab) === -1) {
        return jsonResponse_({ ok: false, error: 'Invalid tab for delete_row' });
      }
      var idKey = String(data.id_key || 'id').trim();
      var idValue = String(
        data.id_value !== undefined && data.id_value !== null && data.id_value !== ''
          ? data.id_value
          : data.taskId || data.id || data.task_id || ''
      ).trim();
      if (!idValue) {
        return jsonResponse_({ ok: false, error: 'Task ID is required.' });
      }
      var deleted = deleteRow_(data.tab, idKey, idValue);
      return jsonResponse_({ ok: true, deleted: deleted });
    }

    if (action === 'clear_demo_data') {
      var ss = SpreadsheetApp.getActiveSpreadsheet();
      var clearTabs = [
        'Leads',
        'Students',
        'Partners',
        'PartnerLedger',
        'Payments',
        'Notices',
        'Blogs',
        'SuccessStories',
        'Marketing',
        'Attendance',
        'AuditLogs',
      ];
      if (data && data.includeCountries === true) {
        clearTabs.push('Countries');
      }
      clearTabs.forEach(function (tabName) {
        var sheet = ss.getSheetByName(tabName);
        if (sheet && sheet.getLastRow() > 1) {
          sheet.deleteRows(2, sheet.getLastRow() - 1);
        }
      });
      SpreadsheetApp.flush();
      clearPublicBundleCache_();
      return jsonResponse_({ ok: true, cleared: clearTabs });
    }

    if (action === 'upload_file' || action === 'backup_media_from_supabase') {
      var props = PropertiesService.getScriptProperties();
      var cfg = DRIVE_BUCKET_CONFIG[data.bucket] || DRIVE_BUCKET_CONFIG.students;
      var folderId = props.getProperty(cfg.prop);
      var parent;
      if (folderId) {
        try {
          parent = DriveApp.getFolderById(folderId);
        } catch (folderErr) {
          folderId = '';
        }
      }
      if (!parent) {
        var root = getOrCreateDriveRootFolder_();
        var iter = root.getFoldersByName(cfg.label);
        parent = iter.hasNext() ? iter.next() : root.createFolder(cfg.label);
        if (cfg.isPublic) {
          trySetPublicViewSharing_(parent);
        }
        props.setProperty(cfg.prop, parent.getId());
      } else if (cfg.isPublic) {
        trySetPublicViewSharing_(parent);
      }

      if (data.subfolder) {
        var safeSub = String(data.subfolder).replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 64);
        if (safeSub) {
          var subIter = parent.getFoldersByName(safeSub);
          parent = subIter.hasNext() ? subIter.next() : parent.createFolder(safeSub);
          if (cfg.isPublic) {
            trySetPublicViewSharing_(parent);
          }
        }
      }

      var mimeType = data.mimeType || 'application/octet-stream';
      var blob;
      if (data.base64Content) {
        var bytes = Utilities.base64Decode(data.base64Content);
        blob = Utilities.newBlob(bytes, mimeType, data.fileName);
      } else if (data.sourceUrl && /^https:\/\//i.test(String(data.sourceUrl))) {
        var fetched = UrlFetchApp.fetch(String(data.sourceUrl), { muteHttpExceptions: true });
        if (fetched.getResponseCode() < 200 || fetched.getResponseCode() >= 300) {
          return jsonResponse_({
            ok: false,
            error: 'Failed to mirror media from Supabase URL (HTTP ' + fetched.getResponseCode() + ').',
          });
        }
        blob = fetched.getBlob();
        blob.setName(data.fileName || 'backup_media');
        if (mimeType) {
          blob.setContentType(mimeType);
        }
      } else {
        return jsonResponse_({ ok: false, error: 'base64Content or https sourceUrl is required.' });
      }

      var file = parent.createFile(blob);
      var shouldBePublic = cfg.isPublic || data.publicAccess === true;
      if (shouldBePublic) {
        trySetPublicViewSharing_(file);
      }
      var isImage = String(mimeType).indexOf('image/') === 0;
      var fileId = file.getId();
      var thumbnailUrl = isImage ? 'https://drive.google.com/thumbnail?id=' + fileId + '&sz=w1600' : '';
      var directImageUrl = isImage ? 'https://lh3.googleusercontent.com/d/' + fileId + '=w1600' : '';
      return jsonResponse_({
        ok: true,
        data: {
          fileId: fileId,
          fileName: file.getName(),
          url: isImage ? thumbnailUrl : file.getUrl(),
          driveUrl: file.getUrl(),
          thumbnailUrl: thumbnailUrl,
          directImageUrl: directImageUrl,
        },
      });
    }

    if (action === 'sync_batch_backup') {
      var items = Array.isArray(data.items) ? data.items : [];
      var tabActionMap = {
        upsert_country: { tab: 'Countries', key: 'slug' },
        upsert_lead: { tab: 'Leads', key: 'lead_id' },
        create_lead: { tab: 'Leads', key: 'lead_id' },
        upsert_student: { tab: 'Students', key: 'student_id' },
        upsert_partner: { tab: 'Partners', key: 'partner_id' },
        upsert_partner_ledger: { tab: 'PartnerLedger', key: 'entry_id' },
        upsert_payment: { tab: 'Payments', key: 'receipt_no' },
        upsert_notice: { tab: 'Notices', key: 'notice_id' },
        upsert_blog: { tab: 'Blogs', key: 'slug' },
        upsert_success_story: { tab: 'SuccessStories', key: 'id' },
        upsert_employee: { tab: 'Employees', key: 'employee_id' },
        upsert_attendance: { tab: 'Attendance', key: 'log_id' },
        upsert_marketing: { tab: 'Marketing', key: 'post_id' },
        upsert_push_subscriber: { tab: 'PushSubscribers', key: 'endpoint' },
        log_audit: { tab: 'AuditLogs', key: 'audit_id' },
        upsert_ai_task: { tab: 'AiTasks', key: 'id' },
        upsert_calling_queue: { tab: 'CallingQueue', key: 'id' },
        upsert_ai_knowledge: { tab: 'AiKnowledgeBase', key: 'id' },
      };
      var syncedCount = 0;
      var errors = [];
      items.forEach(function (entry, idx) {
        try {
          var itemAction = String(entry.action || '');
          var itemData = entry.data || {};
          if (itemAction === 'save_settings') {
            var pairs = itemData.settings || itemData;
            Object.keys(pairs).forEach(function (k) {
              upsertRow_('Settings', 'key', {
                key: k,
                value: String(pairs[k] === undefined || pairs[k] === null ? '' : pairs[k]),
                value_bn: String(pairs[k] === undefined || pairs[k] === null ? '' : pairs[k]),
                category: 'general',
                updated_at: now,
              });
            });
            syncedCount++;
          } else if (itemAction === 'delete_row') {
            deleteRow_(itemData.tab, itemData.id_key || 'id', itemData.id_value);
            syncedCount++;
          } else if (tabActionMap[itemAction]) {
            var mapping = tabActionMap[itemAction];
            upsertRow_(mapping.tab, mapping.key, itemData);
            syncedCount++;
          } else {
            errors.push({ index: idx, action: itemAction, error: 'Unsupported batch action' });
          }
        } catch (batchErr) {
          errors.push({ index: idx, action: entry.action, error: String(batchErr) });
        }
      });
      return jsonResponse_({
        ok: errors.length === 0,
        syncedCount: syncedCount,
        failedCount: errors.length,
        errors: errors,
      });
    }

    if (action === 'whatsapp_menu') {
      var countries = readSheetObjects_('Countries').filter(function (c) {
        return String(c.status || 'Active') === 'Active';
      });
      var choiceIdx = parseInt(String(data.selection || '').trim(), 10) - 1;
      if (!isNaN(choiceIdx) && countries[choiceIdx]) {
        var chosen = countries[choiceIdx];
        return jsonResponse_({
          ok: true,
          reply:
            chosen.name_en +
            ' — ' +
            (chosen.visa_types || 'Study & Work Visa') +
            '. Processing: ' +
            (chosen.processing_time || 'Contact desk') +
            '. Guide: /countries/' +
            chosen.slug,
        });
      }
      var menuText = countries.length
        ? 'Welcome to ' +
          DEFAULT_BRAND_NAME +
          '. Reply with a number: ' +
          countries
            .slice(0, 8)
            .map(function (c, i) {
              return i + 1 + '. ' + c.name_en;
            })
            .join('  ')
        : 'Thank you for contacting ' +
          DEFAULT_BRAND_NAME +
          '. Visit /apply for a free visa eligibility assessment.';
      return jsonResponse_({ ok: true, reply: menuText });
    }

    return jsonResponse_({ ok: false, error: 'Unknown action: ' + action });
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err) });
  }
}

function sendMorningAttendanceAlert() {
  var today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var employees = readSheetObjects_('Employees').filter(function (e) {
    return String(e.status || '').toLowerCase() === 'active';
  });
  var logs = readSheetObjects_('Attendance').filter(function (l) {
    return String(l.date) === today;
  });
  var presentEmails = {};
  logs.forEach(function (l) {
    presentEmails[String(l.email).toLowerCase()] = true;
  });

  var missing = employees.filter(function (emp) {
    return !presentEmails[String(emp.email).toLowerCase()];
  });

  if (missing.length > 0) {
    dispatchAutomation_('attendance.missing', {
      date: today,
      missing_count: missing.length,
      missing_staff: missing.map(function (m) {
        return { name: m.full_name, email: m.email, department: m.department };
      }),
    });
  }
}

/**
 * ============================================================================
 * Daily Auto-Content Trigger (Social Media Studio)
 * ============================================================================
 * সেটআপ নির্দেশনা (ফ্রি Google Apps Script Time-Driven Trigger):
 * ১. Apps Script এডিটরে Project Settings (গিয়ার আইকন) -> Script Properties-এ নিচের ২টি কী সেট করুন:
 *    - APPS_SCRIPT_SECRET : আপনার সার্ভার/Vercel-এর APPS_SCRIPT_SECRET-এর হুবহু মান
 *    - SITE_URL           : আপনার ওয়েবসাইটের লাইভ URL (যেমন: https://wasiaworld.com — শেষে '/' ছাড়া)
 * ২. বাম পাশের মেনু থেকে Triggers (ঘড়ির আইকন) -> "+ Add Trigger" ক্লিক করুন:
 *    - Choose which function to run : triggerDailySocialContent
 *    - Select event source          : Time-driven
 *    - Select type of time based    : Day timer
 *    - Select time of day           : 9am to 10am (Bangladesh Time)
 * ৩. Save দিন। AI Team HQ -> Social Media Studio-তে "Auto-Generate Daily Post" টগল ON থাকলে
 *    প্রতিদিন সকাল ৯টায় স্বয়ংক্রিয়ভাবে ২টি ভিন্ন কনটেন্ট তৈরি হয়ে needs_approval ইনবক্সে জমা হবে।
 */
function triggerDailySocialContent() {
  var props = PropertiesService.getScriptProperties();
  var secret = String(props.getProperty('APPS_SCRIPT_SECRET') || '').trim();
  var siteUrl = String(props.getProperty('SITE_URL') || props.getProperty('APP_BASE_URL') || '')
    .trim()
    .replace(/\/+$/, '');

  if (!secret) {
    throw new Error('Script Property "APPS_SCRIPT_SECRET" সেট করা নেই।');
  }
  if (!siteUrl) {
    throw new Error('Script Property "SITE_URL" সেট করা নেই (যেমন: https://your-domain.com)।');
  }

  var endpoint = siteUrl + '/api/cron/daily-social';
  var response = UrlFetchApp.fetch(endpoint, {
    method: 'post',
    contentType: 'application/json',
    headers: {
      'x-apps-script-secret': secret,
    },
    payload: JSON.stringify({
      triggeredBy: 'apps_script_daily_trigger',
      triggeredAt: new Date().toISOString(),
    }),
    muteHttpExceptions: true,
  });

  var code = response.getResponseCode();
  var bodyText = response.getContentText();
  Logger.log('[Wasia World Daily Social] HTTP ' + code + ' -> ' + bodyText);

  if (code < 200 || code >= 300) {
    throw new Error('Daily Social Trigger ব্যর্থ (HTTP ' + code + '): ' + bodyText);
  }

  try {
    return JSON.parse(bodyText);
  } catch (e) {
    return { ok: true, raw: bodyText };
  }
}

