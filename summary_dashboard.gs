/**
 * summary_dashboard.gs
 * 売上データを月次集計し、サマリーシートへ書き込み＋棒グラフを生成するスクリプト
 */

// シート名の定数
const SHEET_DATA    = '売上データ';
const SHEET_SUMMARY = '月次サマリー';
const CHART_TITLE   = '月次売上推移';

/**
 * メイン処理：集計 → サマリー書き込み → グラフ更新
 * トリガーからも、手動実行からも呼び出す。
 */
function updateMonthlySummary() {
  const ss          = SpreadsheetApp.getActiveSpreadsheet();
  const dataSheet   = ss.getSheetByName(SHEET_DATA);
  const summarySheet = getOrCreateSheet(ss, SHEET_SUMMARY);

  if (!dataSheet) {
    throw new Error(`シート「${SHEET_DATA}」が見つかりません。`);
  }

  // --- 1. 売上データを読み込む ---
  const lastRow = dataSheet.getLastRow();
  if (lastRow < 2) {
    Logger.log('売上データが存在しません。');
    return;
  }

  // 2行目以降のA〜D列を一括取得（0行目はヘッダー）
  const rows = dataSheet.getRange(2, 1, lastRow - 1, 4).getValues();

  // --- 2. 月ごとに集計する ---
  // キー: 'YYYY年M月'  値: { total: 合計金額, count: 件数 }
  const monthMap = {};

  rows.forEach((row) => {
    const rawDate = row[0]; // A列：日付
    const amount  = row[3]; // D列：金額

    // 日付が空または金額が数値でない行はスキップ
    if (!rawDate || typeof amount !== 'number') return;

    const date  = new Date(rawDate);
    const label = `${date.getFullYear()}年${date.getMonth() + 1}月`;

    if (!monthMap[label]) {
      monthMap[label] = { total: 0, count: 0, sortKey: date.getFullYear() * 100 + date.getMonth() + 1 };
    }
    monthMap[label].total += amount;
    monthMap[label].count += 1;
  });

  // 月を昇順ソート
  const sortedMonths = Object.keys(monthMap).sort(
    (a, b) => monthMap[a].sortKey - monthMap[b].sortKey
  );

  // --- 3. 月次サマリーシートを書き直す ---
  summarySheet.clearContents();

  // ヘッダー行
  summarySheet.getRange(1, 1, 1, 3).setValues([['月', '合計売上', '件数']]);

  // データ行
  const outputRows = sortedMonths.map((month) => [
    month,
    monthMap[month].total,
    monthMap[month].count,
  ]);
  if (outputRows.length > 0) {
    summarySheet.getRange(2, 1, outputRows.length, 3).setValues(outputRows);
  }

  // ヘッダーを太字にする
  summarySheet.getRange(1, 1, 1, 3).setFontWeight('bold');

  Logger.log(`集計完了：${sortedMonths.length} か月分のデータを書き込みました。`);

  // --- 4. 棒グラフを更新する ---
  updateBarChart(ss, summarySheet, outputRows.length);
}

/**
 * 棒グラフを作成または上書き更新する
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} ss
 * @param {GoogleAppsScript.Spreadsheet.Sheet} summarySheet
 * @param {number} dataRowCount - データ行数（ヘッダー除く）
 */
function updateBarChart(ss, summarySheet, dataRowCount) {
  // 既存の同タイトルのグラフを削除して作り直す
  const existingCharts = summarySheet.getCharts();
  existingCharts.forEach((chart) => {
    if (chart.getOptions().get('title') === CHART_TITLE) {
      summarySheet.removeChart(chart);
    }
  });

  if (dataRowCount === 0) return;

  // グラフのデータ範囲：A列（月）と B列（合計売上）
  const dataRange = summarySheet.getRange(1, 1, dataRowCount + 1, 2);

  const chart = summarySheet.newChart()
    .setChartType(Charts.ChartType.COLUMN)           // 縦棒グラフ
    .addRange(dataRange)
    .setOption('title', CHART_TITLE)
    .setOption('hAxis.title', '月')
    .setOption('vAxis.title', '売上金額（円）')
    .setOption('legend', { position: 'none' })
    .setPosition(2, 5, 0, 0)                          // E2 の位置に配置
    .setNumRows(dataRowCount + 1)
    .setNumColumns(2)
    .build();

  summarySheet.insertChart(chart);
  Logger.log('棒グラフを更新しました。');
}

/**
 * 毎朝9時の自動実行トリガーを登録する
 * ※ この関数は GASエディタから一度だけ手動実行してください。
 *   以降は毎朝9時に updateMonthlySummary() が自動で実行されます。
 */
function setupDailyTrigger() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  // 同名の既存トリガーを削除して重複登録を防ぐ
  ScriptApp.getProjectTriggers().forEach((trigger) => {
    if (trigger.getHandlerFunction() === 'updateMonthlySummary') {
      ScriptApp.deleteTrigger(trigger);
    }
  });

  // 毎朝9時に実行するトリガーを作成
  ScriptApp.newTrigger('updateMonthlySummary')
    .timeBased()
    .everyDays(1)
    .atHour(9)
    .create();

  Logger.log('毎朝9時の自動実行トリガーを登録しました。');
}

/**
 * 指定した名前のシートを取得し、存在しなければ作成して返す
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} ss
 * @param {string} sheetName
 * @returns {GoogleAppsScript.Spreadsheet.Sheet}
 */
function getOrCreateSheet(ss, sheetName) {
  const sheet = ss.getSheetByName(sheetName);
  if (sheet) return sheet;

  // シートが存在しない場合は末尾に新規作成
  const newSheet = ss.insertSheet(sheetName);
  Logger.log(`シート「${sheetName}」を新規作成しました。`);
  return newSheet;
}
