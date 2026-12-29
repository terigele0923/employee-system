import fs from 'node:fs';
import path from 'node:path';
import { home, stages, readJson, validate, documentFor, markdown, requireThat } from './model.mjs';
import { compare, questions } from './policy.mjs';

const [command,input,stage,output] = process.argv.slice(3);
const root = path.resolve(home, '../..');
const temp = path.join(root,'target/docgen-checks');

async function run() {
  if (command === 'questions') {
    requireThat(stages.includes(input), '工程名を指定してください');
    for (const q of questions(home,input)) console.log(q.id,q.type,q.question);
    return;
  }
  if (['check','fingerprints','compare'].includes(command)) {
    requireThat(input,'入力JSONを指定してください');
    const data = readJson(input);
    const digests = validate(data,{recording:command === 'fingerprints'});
    if (command === 'fingerprints') return console.log(JSON.stringify(digests,null,2));
    if (command === 'compare') {
      requireThat(stage,'比較先JSONを指定してください');
      const next = readJson(stage);
      validate(next);
      return console.log('変更・再確認の対象工程',compare(data,next,stages));
    }
    return console.log('検証済み',data.feature,Object.keys(digests));
  }
  fs.mkdirSync(temp,{recursive:true});
  if (command === 'test') return (await import('./test.mjs')).test(temp);
  const {writeBook,audit} = await import('./excel.mjs');
  if (command === 'templates') {
    requireThat(input,'templates 出力先が必要です');
    fs.mkdirSync(input,{recursive:true});
    for (const s of stages) {
      const dest = path.join(input,s+'-template.xlsx');
      requireThat(!fs.existsSync(dest),'既存ファイル '+dest);
      const file = path.join(temp,s+'-template.xlsx');
      await writeBook(s,documentFor(s),file,true,path.join(temp,'templates',s));
      fs.copyFileSync(file,dest,fs.constants.COPYFILE_EXCL);
      console.log(dest);
    }
    return;
  }
  requireThat(input && ['build','verify'].includes(command),
    'docgen.cmd questions STAGE | check/fingerprints FILE | compare OLD NEW | build/verify FILE STAGE [DIR] | test | templates DIR');
  const data = readJson(input);
  validate(data);
  requireThat(stages.includes(stage) && data[stage], '指定した工程の確定データがありません');
  const doc = documentFor(stage,data);
  const dir = path.join(output || path.join(root,'docs'),stage);
  const file = path.join(dir,data.feature);
  const md = markdown(doc);
  const previews = path.join(temp,data.feature,stage);
  if (command === 'verify') {
    requireThat(fs.readFileSync(file+'.md','utf8').replaceAll('\r\n','\n') === md,'Markdown不一致');
    await audit(file+'.xlsx',doc,previews);
  } else {
    requireThat(!fs.existsSync(file+'.md') && !fs.existsSync(file+'.xlsx'),
      '既存の成果物があります。別の出力先を指定して差分を確認してください');
    const tempFile = path.join(fs.mkdtempSync(path.join(temp,'build-')),data.feature+'.xlsx');
    await writeBook(stage,doc,tempFile,false,previews);
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(file+'.md',md,{flag:'wx'});
    try {
      fs.copyFileSync(tempFile,file+'.xlsx',fs.constants.COPYFILE_EXCL);
    } catch (e) {
      fs.unlinkSync(file+'.md');
      throw e;
    }
  }
  console.log(command, file+'.xlsx', previews);
}

try {
  await run();
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
