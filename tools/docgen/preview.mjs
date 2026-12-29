import fs from 'node:fs/promises';
import path from 'node:path';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

process.on('message',async ({file,previews,views}) => {
  try {
    const book = await SpreadsheetFile.importXlsx(await FileBlob.load(file));
    await fs.mkdir(previews,{recursive:true});
    for (const [i,{name,range}] of views.entries()) {
      const image = await book.render({sheetName:name,range,scale:1,format:'png'});
      const bytes = Buffer.from(await image.arrayBuffer());
      if (bytes.toString('ascii',1,4) !== 'PNG') throw new Error(name+' PNG出力失敗');
      await fs.writeFile(path.join(previews,i+'-'+name+'.png'),bytes);
    }
    process.send({ok:true});
  } catch (e) {
    process.send({error:e.message});
  }
});
