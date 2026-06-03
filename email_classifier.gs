/**
 * email_classifier.gs
 * Gmailの「要処理」ラベル付き未読メールを取得し、Claude APIで分類・要約して
 * スプレッドシートへ記録し、Slackへ通知するスクリプト
 */

// 定数
const LABEL_TODO      = '要処理';
const LABEL_DONE      = '処理済み';
const SHEET_MAIL_LOG  = 'メールログ';
const SHEET_ERROR_LOG = 'エラーログ';
// コスト抑制のためHaikuモデルを使用
const CLAUDE_MODEL    = 'claude-haiku-4-5-20251001';
const CLAUDE_API_URL  = 'https://api.anthropic.com/v1/messages';

/**
 * メイン処理：未読メール取得 → 分類 → 記録 → Slack通知 → ラベル更新
 * トリガーからも手動実行からも呼び出す。
 */
function classifyEmails() {
  const props        = PropertiesService.getScriptProperties();
  const claudeApiKey = props.getProperty('CLAUDE_API_KEY');
  const slackWebhook = props.getProperty('SLACK_WEBHOOK_URL');

  if (!claudeApiKey) {
    logError('スクリプトプロパティ「CLAUDE_API_KEY」が設定されていません。');
    return;
  }
  if (!slackWebhook) {
    logError('スクリプトプロパティ「SLACK_WEBHOOK_URL」が設定されていません。');
    return;
  }

  // 「要処理」ラベルを取得
  const todoLabel = GmailApp.getUserLabelByName(LABEL_TODO);
  if (!todoLabel) {
    logError(`Gmailラベル「${LABEL_TODO}」が見つかりません。`);
    return;
  }

  // 「処理済み」ラベルを取得。なければ作成する。
  const doneLabel = GmailApp.getUserLabelByName(LABEL_DONE)
    || GmailApp.createLabel(LABEL_DONE);

  // 「要処理」ラベル付きスレッドを最大50件取得
  const threads = todoLabel.getThreads(0, 50);
  if (threads.length === 0) {
    Logger.log('処理対象のメールはありません。');
    return;
  }

  const ss      = SpreadsheetApp.getActiveSpreadsheet();
  const mailLog = getOrCreateSheetWithHeader(
    ss, SHEET_MAIL_LOG, ['受信日時', '送信者', '件名', '分類', '要約']
  );

  threads.forEach((thread) => {
    // スレッド内の未読メッセージのみを対象にする
    const unreadMessages = thread.getMessages().filter((m) => m.isUnread());
    if (unreadMessages.length === 0) return;

    unreadMessages.forEach((message) => {
      try {
        const receivedAt = message.getDate();
        const from       = message.getFrom();
        const subject    = message.getSubject();
        // 本文が長い場合は先頭2000文字に制限してAPIコストを抑える
        const body       = message.getPlainBody().slice(0, 2000);

        // Claude APIで分類と要約を取得
        const { category, summary } = classifyWithClaude(claudeApiKey, subject, body);

        // スプレッドシートの「メールログ」シートへ記録
        mailLog.appendRow([receivedAt, from, subject, category, summary]);

        // Slackで担当者へ通知
        notifySlack(slackWebhook, subject, from, category, summary);

        // 処理済みとして既読にする
        message.markRead();

      } catch (err) {
        logError(
          `メール処理中にエラーが発生しました。` +
          `件名:「${message.getSubject()}」 / エラー: ${err.message}`
        );
      }
    });

    // スレッドのラベルを更新：「処理済み」を付与 → 「要処理」を除去
    thread.addLabel(doneLabel);
    thread.removeLabel(todoLabel);
  });

  Logger.log(`処理完了：${threads.length} スレッドを処理しました。`);
}

/**
 * Claude APIを呼び出してメールを分類・要約する
 * @param {string} apiKey - Claude APIキー
 * @param {string} subject - メール件名
 * @param {string} body - メール本文
 * @returns {{ category: string, summary: string }}
 */
function classifyWithClaude(apiKey, subject, body) {
  const prompt =
    `以下のメールを分析し、JSON形式のみで回答してください。\n` +
    `分類は「クレーム」「質問」「注文」「その他」の中から最も適切な1つを選んでください。\n` +
    `要約は日本語で100文字以内にまとめてください。\n\n` +
    `【件名】\n${subject}\n\n` +
    `【本文】\n${body}\n\n` +
    `回答形式（JSONのみ、余計な説明は不要）:\n` +
    `{"category": "分類結果", "summary": "要約文"}`;

  const requestPayload = {
    model: CLAUDE_MODEL,
    max_tokens: 256,
    messages: [{ role: 'user', content: prompt }],
  };

  const fetchOptions = {
    method: 'post',
    contentType: 'application/json',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    payload: JSON.stringify(requestPayload),
    muteHttpExceptions: true,
  };

  const response     = UrlFetchApp.fetch(CLAUDE_API_URL, fetchOptions);
  const statusCode   = response.getResponseCode();
  const responseText = response.getContentText();

  if (statusCode !== 200) {
    throw new Error(`Claude API エラー (HTTP ${statusCode}): ${responseText}`);
  }

  // APIレスポンスのテキストからJSONブロックを抽出
  const responseJson = JSON.parse(responseText);
  const content      = responseJson.content[0].text;
  const jsonMatch    = content.match(/\{[\s\S]*?\}/);

  if (!jsonMatch) {
    throw new Error(`Claude APIの応答からJSONを抽出できませんでした: ${content}`);
  }

  const result = JSON.parse(jsonMatch[0]);

  // 想定外の分類値が返ってきた場合は「その他」にフォールバック
  const validCategories = ['クレーム', '質問', '注文', 'その他'];
  const category = validCategories.includes(result.category) ? result.category : 'その他';

  return { category, summary: result.summary || '' };
}

/**
 * Slack Incoming Webhookで担当者へ通知する
 * @param {string} webhookUrl
 * @param {string} subject - 件名
 * @param {string} from    - 送信者
 * @param {string} category - 分類
 * @param {string} summary  - 要約
 */
function notifySlack(webhookUrl, subject, from, category, summary) {
  const text =
    `*【新着メール通知】*\n` +
    `> *件名：* ${subject}\n` +
    `> *送信者：* ${from}\n` +
    `> *分類：* ${category}\n` +
    `> *要約：* ${summary}`;

  const fetchOptions = {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({ text }),
    muteHttpExceptions: true,
  };

  const response = UrlFetchApp.fetch(webhookUrl, fetchOptions);
  if (response.getResponseCode() !== 200) {
    throw new Error(
      `Slack通知エラー (HTTP ${response.getResponseCode()}): ${response.getContentText()}`
    );
  }
}

/**
 * エラー内容を「エラーログ」シートへ記録する
 * @param {string} message - エラーメッセージ
 */
function logError(message) {
  try {
    const ss       = SpreadsheetApp.getActiveSpreadsheet();
    const errSheet = getOrCreateSheetWithHeader(
      ss, SHEET_ERROR_LOG, ['日時', 'エラー内容']
    );
    errSheet.appendRow([new Date(), message]);
    Logger.log(`[ERROR] ${message}`);
  } catch (e) {
    // エラーログへの書き込み自体が失敗した場合はLogger出力のみ
    Logger.log(`エラーログへの書き込みにも失敗しました: ${e.message}`);
  }
}

/**
 * 指定したシートを取得し、なければ作成してヘッダーを設定して返す
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} ss
 * @param {string} sheetName
 * @param {string[]} headers
 * @returns {GoogleAppsScript.Spreadsheet.Sheet}
 */
function getOrCreateSheetWithHeader(ss, sheetName, headers) {
  let sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
    sheet.getRange(1, 1, 1, headers.length)
      .setValues([headers])
      .setFontWeight('bold');
  }
  return sheet;
}

/**
 * 5分おきに自動実行されるトリガーを登録する
 * ※ この関数はGASエディタから一度だけ手動実行してください。
 *   以降は5分ごとに classifyEmails() が自動で実行されます。
 */
function setupEvery5MinutesTrigger() {
  // 既存の同名トリガーを削除して重複登録を防ぐ
  ScriptApp.getProjectTriggers().forEach((trigger) => {
    if (trigger.getHandlerFunction() === 'classifyEmails') {
      ScriptApp.deleteTrigger(trigger);
    }
  });

  // 5分おきのトリガーを作成
  ScriptApp.newTrigger('classifyEmails')
    .timeBased()
    .everyMinutes(5)
    .create();

  Logger.log('5分おきの自動実行トリガーを登録しました。');
}
