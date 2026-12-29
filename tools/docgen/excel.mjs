import fs from 'node:fs/promises';
import path from 'node:path';
import { fork } from 'node:child_process';
import { Workbook, SpreadsheetFile, FileBlob } from '@oai/artifact-tool';
import JSZip from 'jszip';
import xml from 'xml-js';
import { home, requireThat } from './model.mjs';

const ink = '#163953';
const accent = '#09685F';
const font = {name:'Helvetica Neue',size:10,color:ink};
const end = tab => String.fromCharCode(65 + tab.columns.length);
const col = i => String.fromCharCode(66 + i);
const width = (tab,key) => {
  if (tab.name === '概要') return key === '項目' ? 26 : 92;
  if (['要件ID','ケースID','項目ID','版','判定','分類'].includes(key)) return 16;
  if (['変更内容','復元方法','対応方針'].includes(key)) return 64;
  if (['変更日','利用者','画面名','物理名','型と桁数','利用者区分','項目名'].includes(key)) return 22;
  return tab.columns.length >= 6 ? 28 : 36;
};

function createSheet(book, title, tab) {
  const sheet = book.worksheets.add(tab.name);
  sheet.showGridLines = false;
  sheet.getRange('A1').format.columnWidth = 2;
  tab.columns.forEach((key,i) => {
    sheet.getRange(col(i)+'5').format.columnWidth = width(tab,key);
  });
  const heading = sheet.getRange('B2:'+end(tab)+'2');
  sheet.getRange('B2').values = [[title]];
  heading.format.font = {...font,bold:true,size:14};
  heading.format.rowHeight = 29;
  heading.format.borders = {bottom:{style:'thin',color:'#8DCAC1'}};
  sheet.getRange('B3').values = [[tab.name]];
  sheet.getRange('B3').format.font = {...font,bold:true,color:accent};
  sheet.getRange('B3').format.rowHeight = 21;
  sheet.getRange('A5').values = [['x']];
  sheet.getRange('A5').format.font = {...font,color:'#D2DCE3'};
  const header = sheet.getRange('B5:'+end(tab)+'5');
  header.values = [tab.columns];
  header.format = {fill:ink, font:{...font,bold:true,color:'#FFFFFF'}, horizontalAlignment:'center',
    verticalAlignment:'center',wrapText:true};
  header.format.rowHeight = 32;
  header.format.borders = {insideVertical:{style:'thin',color:'#FFFFFF'}};
  return sheet;
}

function fillSheet(sheet,tab) {
  const rows = tab.rows.length ? tab.rows : [tab.columns.map(() => '')];
  const region = sheet.getRangeByIndexes(5,1,rows.length,tab.columns.length);
  region.setNumberFormat('@');
  region.values = rows.map(r => r.map(v => v.startsWith('=') ? "'" + v : v));
  region.format.font = font;
  region.format.wrapText = true;
  region.format.verticalAlignment = 'center';
  region.format.horizontalAlignment = 'left';
  rows.forEach((row,i) => {
    const band = sheet.getRangeByIndexes(i+5,1,1,row.length);
    band.format.fill = i%2 ? '#F3F7FA' : '#FFFFFF';
    const lines = Math.max(...row.map((value,j) => value.split('\n').reduce((sum,s) => {
      const units = [...s].reduce((n,c) => n + (c.charCodeAt(0) < 128 ? 1.2 : 2.3),0);
      return sum + Math.max(1,Math.ceil(units/(width(tab,tab.columns[j])-3)));
    },0)));
    requireThat(lines <= 22, tab.name + ' 行' + (6+i) + ' が長すぎます。内容を複数行のレコードに分けてください');
    band.format.rowHeight = 14 + lines*17;
  });
  const labels = sheet.getRangeByIndexes(5,1,rows.length,1);
  labels.format.fill = '#E1F2EF';
  labels.format.font = {...font,bold:true,color:accent};
  if (tab.rows.length && tab.name !== '概要') {
    const table = sheet.tables.add('B5:'+end(tab)+(rows.length+5),true,'Records_'+tab.name);
    table.style = 'TableStyleLight1';
    table.showFilterButton = true;
  }
  if (tab.name === '実行記録') sheet.getRange('F6:F'+(5+Math.max(10,rows.length))).dataValidation =
    {rule:{type:'list',values:['合格','不合格','未実施','判定保留']}};
  sheet.freezePanes.freezeRows(5);
}

function verifyHeaders(book, doc) {
  requireThat(book.worksheets.items.length === doc.tabs.length, 'シート数不一致');
  doc.tabs.forEach((tab,i) => {
    const sheet = book.worksheets.getItemAt(i);
    requireThat(sheet.name === tab.name && sheet.getRange('B2').values[0][0] === doc.title &&
      sheet.getRange('B3').values[0][0] === tab.name &&
      JSON.stringify(sheet.getRange('B5:'+end(tab)+'5').values[0]) === JSON.stringify(tab.columns),
      tab.name+' テンプレートの名称・列順不一致');
  });
}

// Run the native image renderer in isolation. Its Windows teardown can crash Node.
async function render(file, tabs, previews) {
  const worker = fork(new URL('./preview.mjs', import.meta.url), [], {stdio:['ignore','inherit','inherit','ipc']});
  try {
    await new Promise((resolve,reject) => {
      worker.once('error',reject);
      worker.once('exit',code => reject(new Error('プレビュー処理が中断しました '+code)));
      worker.once('message',msg => msg.ok ? resolve() : reject(new Error(msg.error)));
      worker.send({file,previews,views:tabs.map(t => ({
        name:t.name,range:'A1:'+end(t)+Math.min(12,6+Math.max(1,t.rows.length))
      }))});
    });
  } finally {
    worker.kill();
  }
}

export async function audit(file, doc, previews) {
  const book = await SpreadsheetFile.importXlsx(await FileBlob.load(file));
  verifyHeaders(book,doc);
  const zip = await JSZip.loadAsync(await fs.readFile(file));
  const signature = [];
  for (const [i,tab] of doc.tabs.entries()) {
    const sheet = book.worksheets.getItemAt(i);
    const raw = await zip.file('xl/worksheets/sheet'+(i+1)+'.xml').async('string');
    const tree = xml.xml2js(raw).elements.find(el => el.type === 'element');
    const parts = tree.elements.filter(el => el.type === 'element').map(el => el.name.split(':').at(-1));
    let prev = -1;
    for (const key of ['hyperlinks','printOptions','pageMargins','pageSetup','drawing','tableParts']) {
      const pos = parts.indexOf(key);
      if (pos < 0) continue;
      requireThat(pos > prev && pos === parts.lastIndexOf(key),tab.name+' XML順序不正');
      prev = pos;
    }
    requireThat(!/\bt="e"|<(?:\w+:)?f[ >]/.test(raw) && (raw.match(/<(?:\w+:)?pane\b/g)??[]).length <= 1, tab.name+' Excelエラーまたは想定外の数式');
    const values = sheet.getRangeByIndexes(5,1,Math.max(1,tab.rows.length),tab.columns.length).values;
    const normalized = values.map(row => row.map(v => v ?? ''));
    const expected = tab.rows.length ? tab.rows : [tab.columns.map(() => '')];
    requireThat(JSON.stringify(normalized) === JSON.stringify(expected),tab.name+' 保存した値が原稿と一致しません');
    const used = sheet.getUsedRange(true).values;
    requireThat(used.length === (tab.rows.length ? 4+tab.rows.length : 4) && used[0].length === tab.columns.length+1,tab.name+' 行数または列数が不正 '+used.length+'x'+used[0].length);
    const header = sheet.getRange('B5');
    requireThat(header.format.font.bold && header.format.font.size === 10 &&
      sheet.getRange('B2').format.font.size === 14,tab.name+' 見出し書式不正');
    const widths = tab.columns.map((key,j) => {
      const actual = sheet.getRange(col(j)+'5').format.columnWidth;
      requireThat(Math.abs(actual-width(tab,key))<1,tab.name+' 列幅不一致 '+actual);
      return actual;
    });
    signature.push([sheet.name,used,widths,header.format.fill.color,normalized.map((_,j)=>sheet.getRange('B'+(j+6)).format.rowHeight)]);
  }
  if (previews) await render(file,doc.tabs,previews);
  return signature;
}

export async function writeBook(stage,doc,file,template,previews) {
  const source = path.join(home,'templates',stage+'-template.xlsx');
  const book = template ? Workbook.create() : await SpreadsheetFile.importXlsx(await FileBlob.load(source));
  if (!template) verifyHeaders(book,doc);
  for (const tab of doc.tabs) {
    const sheet = template ? createSheet(book,doc.title,tab) : book.worksheets.getItem(tab.name);
    fillSheet(sheet,tab);
  }
  book.recalculate();
  await (await SpreadsheetFile.exportXlsx(book)).save(file);
  return audit(file,doc,previews);
}
