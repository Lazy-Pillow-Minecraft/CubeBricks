const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');
const profile =
  process.env.CB_PROJECT_ACTIONS_PROFILE ||
  require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cb-project-actions-'));
if (
  path.dirname(path.resolve(profile)) !== path.resolve(os.tmpdir()) ||
  !path.basename(profile).startsWith('cb-project-actions-')
)
  throw Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CB_PROJECT_ACTIONS_PROFILE: profile };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = require('node:child_process').spawn(require('electron'), ['--no-sandbox', __filename], {
    env,
    windowsHide: true,
    stdio: 'inherit'
  });
  child.on('exit', async (code) => {
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    process.exitCode = code ?? 1;
  });
} else {
  const { app, BrowserWindow } = require('electron');
  app.setPath('userData', profile);
  app.setPath('sessionData', profile);
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch('enable-unsafe-swiftshader');
  const timer = setTimeout(() => {
    console.error('Project actions timed out');
    app.exit(1);
  }, 60000);
  app
    .whenReady()
    .then(async () => {
      const win = new BrowserWindow({
        show: false,
        width: 1360,
        height: 960,
        webPreferences: { offscreen: true, backgroundThrottling: false }
      });
      const errors = [];
      win.webContents.on('console-message', (event) => {
        if (event.level === 'error' && !event.message.startsWith('Failed to load resource:'))
          errors.push(event.message);
      });
      await win.loadFile(path.resolve('src/index.html'));
      const result = await win.webContents.executeJavaScript(`(async()=>{
   const $=s=>document.querySelector(s),wait=ms=>new Promise(r=>setTimeout(r,ms));
   const until=async(fn,label)=>{for(let i=0;i<400;i++){if(fn())return;await wait(15)}throw Error(label+'; '+$('#toast').textContent)};
   const checks=[],check=(name,value)=>{if(!value)throw Error(name+'; '+$('#toast').textContent);checks.push(name)};
   await until(()=>!$('#startupCover'),'startup');
   const {state}=await import('./editor/state.js'),{Cube,CubeBricksProject}=await import('./model.js');
   const {configRegistry,ConfigKey}=await import('./common/config/app-config.js');configRegistry.set(ConfigKey.LANGUAGE,'en');
   const canvas=document.createElement('canvas');canvas.width=canvas.height=4;canvas.getContext('2d').fillRect(0,0,4,4);const png=canvas.toDataURL();
   const cube=new Cube({size:[4,2,3],uvMode:'box',faces:{north:{texture:'#source'}}}),source=new CubeBricksProject({name:'Source',formatId:'bedrock_entity',elements:[cube],outliner:[cube.uid]});
   const data=JSON.parse(source.serialize());data.textures=[{uuid:'source',id:'source',name:'texture.png',source:png,uv_width:4,uv_height:4,layers:[{uid:'base',name:'Base',source:png,visible:true,opacity:100,blendMode:'normal'}],active_layer_uid:'base'}];
   const journalId='project_'+crypto.randomUUID(),store=new Map([[journalId,{content:JSON.stringify(data),filePath:'D:/fixture/source.cbmodel',persistent:true,history:[JSON.stringify(data)],head:0}]]),covers=new Map([[journalId,png]]);
   window.cubeBricksDesktop={
    listWorkspaceProjects:async()=>[...store].map(([journalId,item])=>{const d=JSON.parse(item.content);return{journalId,name:d.name,elementCount:d.elements.length,persistent:item.persistent,filePath:item.filePath,cover:covers.get(journalId)}}),
    recoverProjectJournal:async({journalId})=>({journalId,...store.get(journalId),dirty:true}),
    initProjectJournal:async payload=>{store.set(payload.journalId,{content:payload.content,persistent:payload.imported,history:[payload.content],head:0});return{persistent:payload.imported}},
    commitProjectJournal:async payload=>{const item=store.get(payload.journalId);item.content=payload.content;item.history.splice(item.head+1);item.history.push(item.content);item.head++;return{sequence:item.head+1}},
    checkoutProjectJournal:async payload=>{const item=store.get(payload.journalId),head=payload.direction==='undo'?item.head-1:payload.direction==='redo'?item.head+1:payload.sequence-1;if(head<0||head>=item.history.length)return null;item.head=head;item.content=item.history[head];return{content:item.content,sequence:head+1,textureChanged:true}},
    retainProjectJournal:async({journalId})=>{store.get(journalId).persistent=true;return{persistent:true}},releaseProjectJournal:async()=>true,
    loadProjectCover:async({journalId})=>covers.get(journalId),saveProjectCover:async({journalId,dataUrl})=>{covers.set(journalId,dataUrl);return true},
    deleteWorkspaceProject:async({journalId})=>store.delete(journalId)
   };
   $('#homeRefreshProjects').click();await until(()=>!!$('[data-home-project]'),'home card');
   const home=$('.project-tab.active').dataset.projectTab;
   const menu=async id=>{$('[data-home-project="'+id+'"]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:650,clientY:240}));await wait(30)};
   const click=label=>{const button=[...$('#contextMenu').querySelectorAll('button')].find(button=>button.textContent.trim()===label);if(!button)throw Error('Missing menu: '+label);button.click()};
   await menu(journalId);check('all project menu actions are available',['Edit project properties','Duplicate project','Convert project type'].every(label=>$('#contextMenu').textContent.includes(label)));
   click('Duplicate project');await until(()=>store.size===2&&document.querySelectorAll('[data-home-project]').length===2,'duplicate persisted');
   const [copyId,copyRecord]=[...store].find(([id])=>id!==journalId),copy=JSON.parse(copyRecord.content);
   check('copy is immediately created on the home screen',state.projectHomeActive&&$('.project-tab.active').dataset.projectTab===home);
   check('copy has independent identity and save destination',copy.projectUuid!==data.projectUuid&&!copyRecord.filePath&&copyRecord.persistent&&copy.name==='Source_copy');
   check('copy keeps texture and layer pixels with new references',copy.textures[0].source===png&&copy.textures[0].layers[0].source===png&&copy.textures[0].layers[0].uid!=='base'&&copy.elements[0].faces.north.texture==='#'+copy.textures[0].id);
   check('source snapshot is not overwritten',store.get(journalId).content===JSON.stringify(data));
   await until(()=>document.querySelectorAll('.project-tab').length===1,'temporary copy tabs released');check('copy inherits the project cover',covers.get(copyId)===png);
   await menu(journalId);click('Duplicate project');await until(()=>store.size===3&&document.querySelectorAll('[data-home-project]').length===3,'second copy');
   check('copy names are unique',[...store.values()].some(item=>JSON.parse(item.content).name==='Source_copy_2'));
   await menu(journalId);click('Edit project properties');await until(()=>$('#projectInfoDialog').open,'project properties');
   check('properties edit targets the selected home project',state.projectHomeActive&&$('#projectInfoName').value==='Source');
   $('#projectInfoName').value='Renamed';$('#projectInfoForm').requestSubmit();
   await until(()=>JSON.parse(store.get(journalId).content).name==='Renamed'&&$('[data-home-project="'+journalId+'"]').textContent.includes('Renamed'),'properties persisted to home');
   const sourceTab=[...document.querySelectorAll('.project-tab')].find(tab=>tab.dataset.projectTab!==home);sourceTab.querySelector('[data-close-project-tab]').click();
   await until(()=>document.querySelectorAll('.project-tab').length===1,'closed original');
   await menu(journalId);click('Convert project type');await wait(20);
   const convertButtons=[...$('#contextMenu').querySelectorAll('.context-menu-submenu-panel button')];
   check('conversion lists implemented formats only',convertButtons.length===7&&!convertButtons.some(button=>button.textContent.includes('Generic')));
   const java=convertButtons.find(button=>button.textContent.includes('Java')&&!button.textContent.includes('Mod'));check('Java conversion option exists',!!java);java.click();
   await until(()=>!!$('.app-prompt-dialog[open]'),'conversion mode');
   const prompt=()=>$('.app-prompt-dialog[open]'),sourceBefore=store.get(journalId).content;
   check('conversion defaults to creating a copy',prompt().querySelector('input[type="checkbox"]').checked);
   check('conversion dialog uses the standard themed prompt',prompt().classList.contains('theme-dialog')&&prompt().querySelector('.primary-button').textContent==='Convert');
   prompt().querySelectorAll('.app-prompt-actions button')[1].click();await until(()=>!prompt(),'cancel conversion');await wait(60);
   check('cancel creates no project and changes no source',store.size===3&&store.get(journalId).content===sourceBefore);
   async function chooseJava(){await menu(journalId);click('Convert project type');await wait(15);[...$('#contextMenu').querySelectorAll('.context-menu-submenu-panel button')].find(button=>button.textContent.includes('Java')&&!button.textContent.includes('Mod')).click();await until(()=>!!prompt(),'conversion mode');}
   await chooseJava();prompt().querySelector('.primary-button').click();
   await until(()=>store.size===4&&[...store.values()].some(item=>JSON.parse(item.content).name==='Renamed_copy'&&JSON.parse(item.content).formatId==='java_block_item'),'converted copy saved');
   await until(()=>document.querySelectorAll('.project-tab').length===1,'copy conversion temporary tabs released');
   const [convertedId,convertedRecord]=[...store].find(([,item])=>JSON.parse(item.content).name==='Renamed_copy'),converted=JSON.parse(convertedRecord.content);
   check('default conversion leaves the original snapshot untouched',store.get(journalId).content===sourceBefore&&state.projectHomeActive);
   check('converted copy has a new identity and no original save path',converted.projectUuid!==data.projectUuid&&!convertedRecord.filePath&&convertedRecord.persistent);
   $('[data-home-project="'+convertedId+'"]').click();await until(()=>!state.projectHomeActive&&state.project.formatId==='java_block_item','reopen converted copy');
   $('#sceneCanvas').focus();$('#sceneCanvas').dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,key:'z',ctrlKey:true}));
   await until(()=>state.project.formatId==='bedrock_entity','undo copy conversion');check('copy conversion is undoable within the copy',state.project.name==='Renamed_copy'&&state.project.elements.length===1);
   $('#newProjectTab').click();await until(()=>state.projectHomeActive,'return home');await until(()=>!!$('[data-home-project="'+journalId+'"]'),'original card');
   await chooseJava();check('a fresh conversion starts in copy mode',prompt().querySelector('input[type="checkbox"]').checked);
   prompt().querySelector('input[type="checkbox"]').checked=false;prompt().querySelector('.primary-button').click();
   await until(()=>JSON.parse(store.get(journalId).content).formatId==='java_block_item','direct conversion saved');
   check('opting out converts only the original project',store.size===4&&JSON.parse(store.get(journalId).content).projectUuid===data.projectUuid);
   await until(()=>!!$('[data-home-project="'+journalId+'"]'),'converted original card');
   $('[data-home-project="'+journalId+'"]').click();await until(()=>!state.projectHomeActive&&state.project.formatId==='java_block_item','reopen converted original');
   $('#sceneCanvas').focus();$('#sceneCanvas').dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,key:'z',ctrlKey:true}));
   await until(()=>state.project.formatId==='bedrock_entity','undo original conversion');check('direct conversion remains undoable',state.project.name==='Renamed');
   return checks;
  })()`);
      if (errors.length) throw Error(errors.join('\n'));
      console.log('Project actions:', JSON.stringify(result));
      clearTimeout(timer);
      win.destroy();
      app.exit(0);
    })
    .catch((error) => {
      console.error(error);
      clearTimeout(timer);
      app.exit(1);
    });
}
