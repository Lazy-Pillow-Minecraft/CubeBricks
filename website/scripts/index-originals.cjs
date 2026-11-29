// Local archive index. It is not copied into the published tutorial.
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..');
const archive=path.resolve(process.argv[2]||'D:/CubeBricks-Tutorial-Originals/0.2.4-beta-20261130');
if(path.parse(archive).root.toLowerCase()==='c:\\')throw Error('Keep originals outside C:');
(async()=>{
 const latest=new Map();
 for(const entry of (await fs.readdir(archive,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))){
  if(!entry.isDirectory())continue;
  const folder=path.join(archive,entry.name),manifest=await fs.readFile(path.join(folder,'manifest.json'),'utf8').then(JSON.parse).catch(()=>null);
  if(!manifest)continue;
  for(const shot of manifest.screenshots){const name=shot.scene||shot.name;latest.set(name,{...shot,manifest:path.join(folder,'manifest.json')});}
 }
 const records=[];
 for(const file of (await fs.readdir(path.join(root,'website/public/screenshots'))).filter(name=>name.endsWith('.png')).sort()){
  const name=file.slice(0,-4),shot=latest.get(name);if(!shot)throw Error(`No archived original for ${file}`);
  const original=await fs.readFile(shot.original),website=await fs.readFile(path.join(root,'website/public/screenshots',file));
  records.push({image:file,...shot,originalSha256:crypto.createHash('sha256').update(original).digest('hex'),websiteSha256:crypto.createHash('sha256').update(website).digest('hex')});
 }
 await fs.writeFile(path.join(archive,'index.json'),JSON.stringify({version:require(path.join(root,'package.json')).version,images:records},null,2));
 const relative=file=>path.relative(archive,file).split(path.sep).join('/');
 await fs.writeFile(path.join(archive,'INDEX.md'),`# CubeBricks 教程原图\n\n完整无标注 PNG 与网站图片分开保存。以下每一行对应网站最终使用的图片，原图从不覆盖；旧拍摄批次继续保留。\n\n箭头 SVG 与坐标 JSON 和原图同名，裁切区域记录在批次 manifest 中。没有箭头的图也保留完整原图。用户提供的横幅另存为 user-banner.original.png。\n\n| 网站图片 | 完整无标注原图 | 箭头／裁切资料 |\n| --- | --- | --- |\n${records.map(record=>`| ${record.image} | [打开原图](./${relative(record.original)}) | [拍摄记录](./${relative(record.manifest)}) |`).join('\n')}\n\n机器可读索引和原图校验值见 index.json。\n`);
 console.log(`Indexed ${records.length} website screenshots. Originals: ${archive}`);
})().catch(error=>{console.error(error);process.exitCode=1;});
