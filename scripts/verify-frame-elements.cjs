const { app, BrowserWindow } = require('electron');
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cubebricks-frame-elements-'));
app.setPath('userData', profile);
app.setPath('sessionData', profile);
const errors = [];
app.on('web-contents-created', (_event, contents) =>
  contents.on('console-message', (details) => {
    if (details.level === 'error') errors.push(details.message);
  })
);
app.on('browser-window-created', (_event, win) => {
  win.hide();
  win.webContents.setBackgroundThrottling(false);
});
require('../electron/main.cjs');
app.whenReady().then(async () => {
  let report;
  try {
    const contents = BrowserWindow.getAllWindows()[0].webContents;
    if (contents.isLoading()) await new Promise((resolve) => contents.once('did-finish-load', resolve));
    report = await contents.executeJavaScript(`(async()=>{
      const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
      const check=(value,message)=>{if(!value)throw Error(message);};
      const until=async(test,message)=>{for(let i=0;i<180;i++){if(await test())return;await wait(40);}throw Error(message);};
      await until(()=>!document.querySelector('#startupCover'),'startup completes');
      document.querySelector('[data-home-format="bedrock_entity"]').click();document.querySelector('[data-action="addCube"]').click();
      document.querySelector('[data-action="createTexture"]').click();
      document.querySelector('#textureCreateType').value='solid';document.querySelector('#textureCreateWidth').value='8';document.querySelector('#textureCreateHeight').value='4';
      document.querySelector('#textureCreateForm').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
      const {state}=await import('./editor/state.js');
      await until(()=>state.textureAssets.length===1&&document.querySelector('#textureCanvas').width===8,'texture is ready');
      document.querySelector('.mode-tab[data-mode="paint"]').click();
      const asset=()=>state.textureAssets[0],source=asset().source,canvas=document.querySelector('#textureCanvas');
      const pixels=canvas.toDataURL(),geometry=JSON.stringify(state.project.elements);
      const select=document.querySelector('[data-texture-mode]');
      check([...select.options].map(option=>option.value).join(',')==='default,tiled','animation is not an exclusive texture mode');
      select.value='tiled';select.dispatchEvent(new Event('change',{bubbles:true}));
      const enabled=document.querySelector('[data-texture-animation]');enabled.checked=true;enabled.dispatchEvent(new Event('change',{bubbles:true}));
      check(asset().mode==='tiled'&&asset().animation.enabled,'animation is an additional tiled-texture property');
      const normal=document.querySelector('[data-texture-mode]');normal.value='default';normal.dispatchEvent(new Event('change',{bubbles:true}));
      check(asset().mode==='default'&&asset().animation.enabled,'animation survives switching to normal texture mode');
      document.querySelector('[data-open-layer-editor]').click();
      await until(()=>document.querySelector('#layerEditorDialog').open,'layer manager opens');
      const list=document.querySelector('#textureFrameList'),rows=()=>[...list.querySelectorAll('[data-texture-frame]')];
      const add=()=>document.querySelector('#addTextureFrame').click();
      const key=(value,ctrl=true)=>list.dispatchEvent(new KeyboardEvent('keydown',{key:value,ctrlKey:ctrl,bubbles:true,cancelable:true}));
      check(list.closest('#layerEditorDialog'),'frame editing is contained in the layer manager');
      check(list.getBoundingClientRect().left>document.querySelector('#layerEditorListHost').getBoundingClientRect().left,'frames have their own right-hand column');
      add();add();check(rows().length===2,'frame elements can be added');
      key('c');key('v');check(rows().length===3,'copy and paste add an independent frame element');
      const pasted=asset().animation.frames[2];check(pasted.uid!==asset().animation.frames[1].uid,'pasted frame has a new UUID');
      key('x');check(rows().length===2,'cut removes only the chosen frame');key('v');check(rows().length===3,'cut frame can be pasted');
      key('d');check(rows().length===4,'duplicate adds another frame');key('Delete',false);check(rows().length===3,'Delete affects frames instead of cubes or layers');
      check(state.project.elements.length===1,'frame shortcuts never delete the model');
      check(!list.querySelector('input,[data-layer-visible],[data-layer-toggle]'),'frames expose no grouping or visibility controls');
      check(asset().animation.frames.every(frame=>Object.keys(frame).sort().join(',')==='name,type,uid'),'frame elements contain no pixel or rendering implementation');
      rows()[0].click();check(asset().source===source&&canvas.toDataURL()===pixels,'selecting a frame does not change pixels');
      const before=asset().animation.frames.map(frame=>frame.uid),first=rows()[0],rect=first.getBoundingClientRect(),bounds=list.getBoundingClientRect();
      first.dispatchEvent(new PointerEvent('pointerdown',{button:0,pointerId:12,bubbles:true,clientX:rect.left+50,clientY:rect.top+15}));
      document.dispatchEvent(new PointerEvent('pointermove',{pointerId:12,bubbles:true,cancelable:true,clientX:bounds.right+2000,clientY:bounds.bottom+2000}));
      check(document.querySelector('#layerEditorDialog .texture-layer-drag-ghost'),'frame drag ghost stays in the visible dialog layer');
      document.dispatchEvent(new PointerEvent('pointerup',{pointerId:12,bubbles:true,clientX:bounds.right+2000,clientY:bounds.bottom+2000}));
      const after=asset().animation.frames.map(frame=>frame.uid);
      check(after.join(',')===[...before.slice(1),before[0]].join(','),'frame dragging sorts only by mouse Y and clamps at the bottom');
      check(asset().source===source&&JSON.stringify(state.project.elements)===geometry,'frame metadata edits do not alter pixels or geometry');
      await wait(700);
      key('z');await until(()=>asset().animation.frames.map(frame=>frame.uid).join(',')===before.join(','),'frame ordering can be undone');
      list.dispatchEvent(new KeyboardEvent('keydown',{key:'z',ctrlKey:true,shiftKey:true,bubbles:true,cancelable:true}));
      await until(()=>asset().animation.frames.map(frame=>frame.uid).join(',')===after.join(','),'frame ordering can be redone');
      const current=asset();current.layers=Array.from({length:20},(_,index)=>({uid:'nested_'+index,type:'group',name:'group_'+index,parentUid:index?'nested_'+(index-1):null,visible:true,opacity:100,blendMode:'normal'}));
      current.activeLayerUid='nested_19';document.querySelector('[data-add-layer-group]').click();
      const scroll=document.querySelector('#layerEditorListHost .texture-layer-panel-scroll');
      await until(()=>scroll.scrollWidth>scroll.clientWidth+100,'deep layer nesting exposes horizontal scrolling');
      check(scroll.querySelectorAll('[data-layer-row]')[20].getBoundingClientRect().width>=219,'deeply nested cards retain usable width');
      const header=scroll.querySelector('.texture-layer-panel-header'),initial=header.getBoundingClientRect();
      scroll.scrollLeft=100;check(scroll.scrollLeft===100,'layer contents can scroll horizontally');
      scroll.scrollTop=1000;await wait(60);
      const pinned=header.getBoundingClientRect();
      check(Math.abs(pinned.top-initial.top)<2&&Math.abs(pinned.left-initial.left)<2,'layer controls stay pinned on both axes');
      check(pinned.width<=scroll.clientWidth,'layer controls fit the visible viewport');
      const viewport=scroll.getBoundingClientRect();
      const overflowRow=[...scroll.querySelectorAll('[data-layer-row]')].find(row=>{
        const r=row.getBoundingClientRect();return r.right>viewport.right&&r.top+r.height/2>pinned.bottom&&r.top+r.height/2<viewport.bottom;
      });
      check(overflowRow,'test has a visible row whose right border overflows');
      const port=document.querySelector('[data-frame-port="layer"][data-port-uid="'+overflowRow.dataset.layerRow+'"]');
      check(port&&Math.abs(port.getBoundingClientRect().x+port.getBoundingClientRect().width/2-(viewport.right-2))<2,'overflowing layer port snaps to the list right border');
      return {ok:true,checks:['additional animation property','right-hand frame list','create, delete, copy, paste, cut and duplicate','independent frame UUIDs','no frame pixel implementation','Y-only drag ordering','undo and redo','deep-layer horizontal scrolling','pinned layer controls']};
    })()`);
    if (errors.length) throw Error(errors.join('\n'));
    const capture = await contents.capturePage();
    fs.mkdirSync(path.resolve('build/performance'), { recursive: true });
    fs.writeFileSync(path.resolve('build/performance/frame-elements.png'), capture.toPNG());
  } catch (error) {
    report = { ok: false, error: error.stack, errors };
  }
  fs.mkdirSync(path.resolve('build/performance'), { recursive: true });
  fs.writeFileSync(path.resolve('build/performance/frame-elements.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
  app.exit(report.ok ? 0 : 1);
});
