// Real application screenshots. No foreground window, OS input, or user profile.
// Every clean PNG is archived before the annotation overlay is added.
const fs = require('node:fs/promises');
const syncFs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, "../..");
const version = require(path.join(root, 'package.json')).version;
const names = ['home', 'new-project', 'modeling', 'uv-template', 'painting', 'layers', 'skin', 'animation', 'curves', 'variables', 'bone', 'export', 'settings',
  'modifier-entry','modifier-xyz','modifier-panel','modifier-handle','modifier-moved','modifier-radial','modifier-mandala','modifier-baked','copy-nodes','copy-rotated',
  'flipbook-before','flipbook-links','curve-function','curve-bezier','applied-before','applied-after','toolbox','paint-symmetry','shape-curve','shape-node'];
const argument = key => process.argv.find(value => value.startsWith(`${key}=`))?.slice(key.length + 1);
const archiveRoot = path.resolve(argument('--originals') || `D:/CubeBricks-Tutorial-Originals/${version}-20261130`);
if (path.parse(archiveRoot).root.toLowerCase() === 'c:\\') throw Error('Original screenshot archive must be outside C:');
const output = path.join(root, 'website/public/screenshots');
const profiles = path.join(root, 'build/tutorial-capture');

async function prepareScene(scene) {
  const $ = selector => document.querySelector(selector);
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const until = async (test, label) => {
    const end = performance.now() + 18000;
    while (!test()) { if (performance.now() > end) throw Error(`Timed out: ${label}`); await wait(40); }
  };
  await until(() => !$('#startupCover') && window.CubeBricks?.config, 'application startup');
  window.CubeBricks.config.set('application.language', 'zh-Hans');
  $('[data-action="theme"]').click();
  $('[data-settings-page="appearance"]').click();
  $('[data-preset="violet"]').click();
  window.CubeBricks.config.set('application.theme-mode', 'dark');
  $('#themeDialog').close();
  const arrows = [];
  let cropSelector = null;
  let customClip = null;
  const pointTo = (selector, dx = -190, dy = 100) => {
    const element = $(selector), rect = element?.getBoundingClientRect();
    if (!rect || rect.width < 2 || rect.height < 2) throw Error(`Screenshot target not visible: ${selector}`);
    const x = rect.left + rect.width / 2, y = rect.top + Math.min(rect.height / 2, 28);
    arrows.push({ from: [Math.max(30, Math.min(innerWidth - 30, x + dx)), Math.max(30, Math.min(innerHeight - 30, y + dy))], to: [x, y], selector });
  };
  const finish = () => {
    const rect=customClip || (cropSelector ? $(cropSelector).getBoundingClientRect() : null);
    const clip=rect ? {x:Math.max(0,Math.floor(rect.left)-8),y:Math.max(0,Math.floor(rect.top)-8),
      width:Math.min(innerWidth-Math.max(0,Math.floor(rect.left)-8),Math.ceil(rect.width)+16),
      height:Math.min(innerHeight-Math.max(0,Math.floor(rect.top)-8),Math.ceil(rect.height)+16)} : undefined;
    return {viewport:[innerWidth,innerHeight],scene,arrows:['new-project','modifier-entry','variables','bone'].includes(scene)?arrows:[],clip,
      accent:getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()};
  };
  if (scene === 'home') { pointTo('[data-home-format="bedrock_entity"]', 270, 50); return finish(); }
  if (scene === 'new-project') {
    $('[data-home-format="java_block_item"]').click();
    await until(() => $('#newModelProjectForm').getBoundingClientRect().width > 0, 'new project dialog');
    $('#newModelProjectName').value = '第一个方块';
    pointTo('#newModelJavaVersionButton', -190, -80); return finish();
  }
  if (scene === 'skin') {
    $('[data-home-format="minecraft_skin"]').click();
    await until(() => $('#skinPickerList').children.length > 2, 'skin model catalog');
    await wait(800);
    const card = $('#skinPickerList button');
    if (!card) throw Error('Skin catalog has no selectable model');
    card.click(); await wait(1800);
    pointTo('#skinPickerGameTexture', 170, -75); return finish();
  }
  $('[data-home-format="bedrock_entity"]').click();
  $('#newModelProjectName').value = '紫晶小人';
  $('#newModelProjectForm').requestSubmit(); await wait(160);
  const { state } = await import('./editor/state.js');
  const { Cube, Group, BoneElement, BezierElement, CubeBricksProject } = await import('./model.js');
  if(scene.startsWith('shape-')){
    const curve=new BezierElement({uid:'shape-demo',name:'包络曲线示例',dimension:3,variant:'envelope',color:'#9061c9',
      nodes:[{position:[-8,0,0]},{position:[0,6,0]},{position:[8,2,0]}],parameters:{radius:1.5,nestedBake:true}});
    state.project=new CubeBricksProject({name:'包络曲线图解',formatId:'bedrock_entity',elements:[curve],outliner:[curve.uid]});
    Object.assign(state,{selectedUid:curve.uid,selectedUids:new Set([curve.uid]),target:[0,3,0],zoom:1.2,yaw:-.5,pitch:.3});
    $('.mode-tab[data-mode="paint"]').click();$('.mode-tab[data-mode="edit"]').click();await wait(350);
    if(scene==='shape-node'){state.selectedCurveNodeIndex=1;$('.mode-tab[data-mode="paint"]').click();$('.mode-tab[data-mode="edit"]').click();await wait(150);}
    return finish();
  }
  if(scene.startsWith('modifier-') || scene.startsWith('copy-')) {
    state.project = new CubeBricksProject({name:'修改器图解',formatId:'bedrock_entity',
      elements:[new Cube({uid:'post',name:'LeftPost',position:[3,0,-1],size:[2,8,2],color:'#b68bdf'}),
        new Cube({uid:'arm',name:'LeftTop',position:[3,6,-1],size:[5,2,2],color:'#9061c9'})],
      groups:[new Group({uid:'motif',name:'LeftBracket',children:['post','arm'],pivot:[0,0,0]})],outliner:['motif']});
    Object.assign(state,{selectedUid:'motif',selectedUids:new Set(['motif']),target:[0,4,0],zoom:1.4,yaw:-.55,pitch:.3});
    $('.mode-tab[data-mode="paint"]').click();$('.mode-tab[data-mode="edit"]').click();await wait(350);
    $('[data-inspector-page="modifiers"]').click();await wait(100);
    if(scene==='modifier-entry') {pointTo('[data-action="addModifier"]',-180,90);return finish();}
    $('[data-modifier-add-type]').value=scene.startsWith('copy-')?'element_copy':'symmetry';
    $('[data-action="addModifier"]').click();await wait(220);
    const change = async (selector,value) => {
      const input=$(selector);if(!input)throw Error(`Missing modifier control ${selector}`);
      input.value=String(value);input.dispatchEvent(new Event(input.type==='number'?'input':'change',{bubbles:true}));input.blur();await wait(100);
    };
    if(scene.startsWith('copy-')) {
      $('[data-copy-node-add]').click();await wait(100);
      await change('[data-modifier-vector$=".position"][data-axis="0"]',-6);
      if(scene==='copy-rotated') await change('[data-modifier-vector$=".rotation"][data-axis="1"]',60);
      $('[data-copy-node-add]')?.click();await wait(100);
      const x=$('[data-modifier-vector$=".position"][data-axis="0"]');
      if(x)await change('[data-modifier-vector$=".position"][data-axis="0"]',12);
      return finish();
    }
    if(scene==='modifier-panel') {
      const handle=$('#inspector').closest('[data-panel]').querySelector('.dock-resizer-bottom'),rect=handle.getBoundingClientRect();
      handle.setPointerCapture=()=>{};handle.releasePointerCapture=()=>{};
      const options={bubbles:true,cancelable:true,pointerId:80,button:0,clientX:rect.x+rect.width/2,clientY:rect.y+rect.height/2};
      handle.dispatchEvent(new PointerEvent('pointerdown',options));handle.dispatchEvent(new PointerEvent('pointermove',{...options,clientY:options.clientY+450}));handle.dispatchEvent(new PointerEvent('pointerup',{...options,clientY:options.clientY+450}));
      await wait(200);cropSelector='#inspector .modifier-card';return finish();
    }
    if(['modifier-radial','modifier-mandala'].includes(scene)) {
      await change('[data-modifier-field="mode"]',scene==='modifier-radial'?'radial':'mandala');
      await change('[data-modifier-field="copies"]',5);
    }
    if(scene==='modifier-moved')await change('[data-modifier-vector="anchor.position"][data-axis="0"]',2);
    if(scene==='modifier-handle') {
      const button=$('[data-edit-modifier-anchor]');if(!button.classList.contains('active'))button.click();
      $('[data-tool="rotate"]').click();await wait(120);cropSelector='#viewport';
    }
    if(scene==='modifier-baked') {$('[data-modifier-bake]').click();await wait(150);$('[data-inspector-page="basic"]')?.click();}
    return finish();
  }
  const pieces = [
    ['body-cube', '躯干', [-4, 7, -2], [8, 8, 4], '#9061c9'],
    ['head-cube', '头部', [-3, 15, -3], [6, 6, 6], '#c3a0e8'],
    ['left-arm-cube', '左臂', [-7, 7, -1.5], [3, 8, 3], '#ac80d7'],
    ['right-arm-cube', '右臂', [4, 7, -1.5], [3, 8, 3], '#ac80d7'],
    ['left-leg-cube', '左腿', [-3.5, 0, -1.5], [3, 7, 3], '#6f4d9e'],
    ['right-leg-cube', '右腿', [.5, 0, -1.5], [3, 7, 3], '#6f4d9e']
  ].map(([uid, name, position, size, color]) => new Cube({ uid, name, position, size, color }));
  if (scene === 'bone') pieces.push(new BoneElement({uid:'tutorial-bone',name:'独立骨骼',position:[10,0,0]}));
  const specs = [
    ['body', 'Body', [0,11,0], 'body-cube'], ['head', 'Head', [0,15,0], 'head-cube'],
    ['left_arm', 'LeftArm', [-4,14,0], 'left-arm-cube'], ['right_arm', 'RightArm', [4,14,0], 'right-arm-cube'],
    ['left_leg', 'LeftLeg', [-2,7,0], 'left-leg-cube'], ['right_leg', 'RightLeg', [2,7,0], 'right-leg-cube']
  ];
  const groups = [new Group({uid:'root',name:'Root',children:specs.map(s=>s[0])}),
    ...specs.map(([uid,name,pivot,child])=>new Group({uid,name,pivot,children:[child]}))];
  state.project = new CubeBricksProject({name:'紫晶小人',formatId:'bedrock_entity',elements:pieces,groups,outliner:scene === 'bone' ? ['root','tutorial-bone'] : ['root'],
    molangVariables:[{uid:'wave',name:'挥手幅度',field:'v.wave',value:32,description:'手臂摆动幅度，单位为度。'},
      {uid:'speed',name:'播放速度',field:'v.speed',value:1,description:'预览使用的速度倍率。'}],
    animations:[{uid:'wave-clip',name:'animation.amethyst.wave',fps:24,length:48,loop:'loop',tracks:{
      body:{position:[{frame:0,value:[0,0,0]},{frame:24,value:[0,1,0]},{frame:48,value:[0,0,0]}]},
      head:{rotation:[{frame:0,value:[0,-12,0]},{frame:24,value:[0,12,0]},{frame:48,value:[0,-12,0]}]},
      right_arm:{rotation:[{frame:0,value:[0,0,'math.sin(q.anim_time * 360 * v.speed) * v.wave']},{frame:48,value:[0,0,'math.sin(q.anim_time * 360 * v.speed) * v.wave']}]},
      left_arm:{rotation:[{frame:0,value:[0,0,-10]},{frame:24,value:[0,0,10]},{frame:48,value:[0,0,-10]}]}
    } }]
  });
  const selection=scene.startsWith('applied-')?'body-cube':'right_arm';
  if(scene.startsWith('applied-'))state.project.getNode('body-cube').rotation=[0,0,15];
  Object.assign(state,{selectedUid:selection,selectedUids:new Set([selection]),activeAnimationUid:'wave-clip',timelineFrame:10,
    target:[0,10,0],zoom:.9,yaw:-.6,pitch:.25});
  $('.mode-tab[data-mode="paint"]').click(); $('.mode-tab[data-mode="edit"]').click(); await wait(450);
  if (scene === 'modeling') { pointTo('#outliner', -190, 60); return finish(); }
  if(scene.startsWith('applied-')) {
    if(scene==='applied-after'){
      $('[data-transform-action="apply"][data-transform-kind="position"]').click();
      $('[data-transform-action="apply"][data-transform-kind="rotation"]').click();await wait(150);
    }
    $('.applied-transform-actions').scrollIntoView({block:'nearest'});return finish();
  }
  if(scene==='toolbox') {
    $('[data-tool="toolbox"]').click();$('[data-toolbox-picker="category"]').click();
    $('[data-toolbox-choice="category"][data-value="rotate"]').click();return finish();
  }
  if (scene === 'settings') {
    $('[data-action="theme"]').click(); $('[data-settings-page="appearance"]').click();
    await wait(300); pointTo('[data-preset="violet"]', 160, -80); return finish();
  }
  if (scene === 'bone') {
    $('#outliner').scrollTop=10000; await wait(250);
    const item = $('.outliner-item[data-uid="tutorial-bone"]');
    if (!item) throw Error('Bone is missing from scene tree: '+$('#outliner').textContent);
    item.click();
    await wait(100); pointTo('#inspector .bone-edit-toggle', -210, -70); return finish();
  }
  if (['animation','curves','variables','curve-function','curve-bezier'].includes(scene)) {
    $('.mode-tab[data-mode="animate"]').click(); await wait(550);
    if (scene === 'variables') {
      $('.dock-stack-tab[data-stack-panel="variables"]')?.click(); await wait(300);
      pointTo('#molangVariablesPanel [data-variable-row]', -200, 110);
    } else if (['curves','curve-function','curve-bezier'].includes(scene)) {
      $('.outliner-item[data-uid="body"]')?.click(); await wait(450);
      const line = $('[data-animation-segment][data-animation-channel="position"][data-animation-from="0"]');
      if (!line) throw Error('Animation transition is missing');
      const rect=line.getBoundingClientRect(), options={bubbles:true,cancelable:true,pointerId:7,button:0,clientX:rect.left+rect.width/2,clientY:rect.top+rect.height/2};
      line.dispatchEvent(new PointerEvent('pointerdown',options)); window.dispatchEvent(new PointerEvent('pointerup',options)); await wait(150);
      if(scene==='curves'){$('[data-easing-family="back"]').click(); $('[data-easing-mode="inout"]').click();}
      else {
        $('[data-easing-family="custom"]').click();await wait(70);
        if(scene==='curve-function'){
          const input=$('[data-animation-curve-function]');input.value='math.sin(180 * x)';input.dispatchEvent(new Event('input',{bubbles:true}));input.blur();
        }else{
          $('[data-curve-mode="bezier"]').click();await wait(100);
          const svg=$('[data-animation-easing-curve] svg'),handle=svg.querySelector('[data-drawing-control="0"]'),circle=handle.querySelector('circle:last-child');
          const point=new DOMPoint(Number(circle.getAttribute('cx')),Number(circle.getAttribute('cy'))).matrixTransform(svg.getScreenCTM());
          const options={bubbles:true,cancelable:true,pointerId:35,button:0,clientX:point.x,clientY:point.y};
          handle.dispatchEvent(new PointerEvent('pointerdown',options));window.dispatchEvent(new PointerEvent('pointermove',{...options,clientY:point.y-35}));window.dispatchEvent(new PointerEvent('pointerup',{...options,clientY:point.y-35}));
        }
      }
      await wait(120);
      if(scene.startsWith('curve-')){
        $('[data-panel="animationManager"] .dock-collapse').click();await wait(180);
        $('#animationFrameProperties').scrollTop=0;cropSelector='[data-panel="frameProperties"]';
      }
      $('[data-animation-easing-curve]').scrollIntoView({block:'nearest'}); await wait(150);
      pointTo('[data-animation-easing-curve]', 180, -50);
    } else pointTo('#animationTimeline', -160, -135);
    return finish();
  }
  state.selectedUid='root';state.selectedUids=new Set(['root']);
  $('[data-action="createTexture"]').click(); await wait(180);
  $('#textureCreateName').value='amethyst.png';
  if (scene === 'uv-template') { pointTo('#textureCreateType', -210, 80); return finish(); }
  $('#textureCreateType').value='template'; $('#textureCreateForm').requestSubmit();
  await until(()=>state.textureAssets.length>0 && !$('#textureCreateDialog').open, 'texture template');
  $('.mode-tab[data-mode="paint"]').click(); await wait(450);
  if(scene==='paint-symmetry'){
    $('.dock-stack-tab[data-stack-panel="paintOperators"]').click();await wait(100);
    $('[data-operator-add-type]').value='paint_symmetry';$('[data-action="addOperator"]').click();await wait(700);
    const button=$('[data-edit-operator-anchor]');if(!button.classList.contains('active'))button.click();
    $('[data-inspector-page="operators"]')?.click();await wait(150);return finish();
  }
  if (scene === 'export') { $('[data-action="export"]').click(); await wait(250); return finish(); }
  $('.dock-stack-tab[data-stack-panel="layers"]')?.click(); await wait(200);
  if (scene === 'layers' || scene.startsWith('flipbook-')) {
    // Open through the actual panel action below, retaining the editor's dependencies.
    const buttons = [...$('#textureFeatureControls').querySelectorAll('button')];
    const settings = buttons.find(b=>/设置|編輯|编辑|設定/.test(b.title+' '+b.getAttribute('aria-label')));
    if (!settings) throw Error('Layer editor button not found: '+buttons.map(b=>b.outerHTML).join(''));
    settings.click(); await until(()=>$('#layerEditorDialog').open,'layer editor');
    if(scene.startsWith('flipbook-')){
      $('[data-add-layer]').click();await wait(80);
      const toggle=$('[data-texture-animation]');toggle.checked=true;toggle.dispatchEvent(new Event('change',{bubbles:true}));await wait(100);
      $('#addTextureFrame').click();$('#addTextureFrame').click();$('#addTextureFrame').click();await wait(100);
      if(scene==='flipbook-links'){
        const asset=state.textureAssets[0],ids=asset.animation.frames.map(frame=>frame.uid),layers=asset.layers.filter(layer=>layer.type!=='group');
        const connect=async(layer,frame)=>{
          const port=$(`#textureFrameConnections [data-frame-port="layer"][data-port-uid="${layer}"]`);
          const target=$(`#textureFrameConnections [data-frame-port="frame"][data-port-uid="${frame}"]`);
          const from=port.getBoundingClientRect(),to=target.getBoundingClientRect(),options={bubbles:true,cancelable:true,pointerId:50,button:0};
          port.dispatchEvent(new PointerEvent('pointerdown',{...options,clientX:from.x+from.width/2,clientY:from.y+from.height/2}));
          document.dispatchEvent(new PointerEvent('pointermove',{...options,clientX:to.x+to.width/2,clientY:to.y+to.height/2}));
          target.dispatchEvent(new PointerEvent('pointerup',{...options,clientX:to.x+to.width/2,clientY:to.y+to.height/2}));await wait(80);
        };
        await connect(layers[0].uid,ids[0]);await connect(layers[0].uid,ids[1]);await connect(layers[1].uid,ids[1]);await connect(layers[1].uid,ids[2]);
        $(`#textureFrameList [data-texture-frame="${ids[1]}"]`).click();
      }
      const list=$('.layer-editor-list').getBoundingClientRect(),frames=$('#textureFrameEditor').getBoundingClientRect();
      const rows=[...document.querySelectorAll('#layerEditorListHost [data-layer-row],#textureFrameList [data-texture-frame]')].map(node=>node.getBoundingClientRect());
      customClip={left:list.left-12,top:list.top-18,width:frames.right-list.left+24,height:Math.max(...rows.map(r=>r.bottom))-list.top+38};return finish();
    }
    pointTo('#layerEditorListHost', -170, -100);
  } else { $('[data-tool="brush"]').click(); pointTo('#textureCanvas', 200, 60); }
  return finish();
}

function addOverlay(metadata) {
  const namespace='http://www.w3.org/2000/svg', overlay=document.createElementNS(namespace,'svg');
  overlay.setAttribute('viewBox',`0 0 ${metadata.viewport.join(' ')}`);
  overlay.style.cssText='position:fixed;inset:0;width:100%;height:100%;z-index:2147483647;pointer-events:none';
  overlay.innerHTML='<defs><marker id="tutorialArrow" markerWidth="23" markerHeight="23" refX="20" refY="11.5" orient="auto" markerUnits="userSpaceOnUse"><path d="M0 1L22 11.5L0 22L5 11.5Z" fill="#ff3434"/></marker></defs>'+metadata.arrows.map(({from:[x,y],to:[a,b]})=>`<path d="M${x} ${y}Q${x} ${b} ${a} ${b}" fill="none" stroke="#ff3434" stroke-width="6" stroke-linecap="round" marker-end="url(#tutorialArrow)"/>`).join('');
  (document.querySelector('dialog[open]') || document.documentElement).append(overlay); return overlay.outerHTML;
}

if (!process.versions.electron) {
  (async()=>{
    await fs.mkdir(profiles,{recursive:true});
    const profile=await fs.mkdtemp(path.join(profiles,'profile-'));
    const env={...process.env,CUBEBRICKS_TUTORIAL_PROFILE:profile};delete env.ELECTRON_RUN_AS_NODE;
    const child=require('node:child_process').spawn(require(path.join(root,'node_modules/electron')),['--no-sandbox',__filename,...process.argv.slice(2)],{cwd:root,env,windowsHide:true,stdio:'inherit'});
    child.once('error',error=>{console.error(error);process.exitCode=1;});
    child.once('exit',async code=>{
      const resolved=path.resolve(profile);
      if(path.dirname(resolved)!==profiles || !path.basename(resolved).startsWith('profile-')) throw Error('Refusing unexpected profile cleanup');
      await fs.rm(resolved,{recursive:true,force:true,maxRetries:3,retryDelay:100});process.exitCode=code??1;
    });
  })().catch(error=>{console.error(error);process.exitCode=1;});
} else {
  const {app,BrowserWindow}=require('electron');
  const profile=process.env.CUBEBRICKS_TUTORIAL_PROFILE;
  if(!profile || path.dirname(path.resolve(profile))!==profiles) throw Error('Missing isolated profile');
  app.setPath('userData',profile);app.setPath('sessionData',profile);
  app.disableHardwareAcceleration();app.commandLine.appendSwitch('enable-unsafe-swiftshader');app.commandLine.appendSwitch('force-device-scale-factor','1');
  app.on('window-all-closed',()=>{});
  app.whenReady().then(async()=>{
    await fs.mkdir(output,{recursive:true});
    const run=path.join(archiveRoot,new Date().toISOString().replace(/[:.]/g,'-'));
    await fs.mkdir(run,{recursive:true});
    const selected=argument('--scenes')?.split(',')||names, manifest={version,created:new Date().toISOString(),method:'hidden Electron capturePage',screenshots:[]};
    for(const scene of selected){
      if(!names.includes(scene)) throw Error(`Unknown screenshot scene: ${scene}`);
      const large=scene.startsWith('flipbook-')||scene.startsWith('curve-');
      const window=new BrowserWindow({show:false,width:large?1920:1600,height:large?1200:1000,frame:false,webPreferences:{offscreen:true,backgroundThrottling:false,partition:`tutorial-${scene}-${Date.now()}`}});
      await window.loadFile(path.join(root,'src/index.html'));
      const metadata=await window.webContents.executeJavaScript(`(${prepareScene.toString()})(${JSON.stringify(scene)})`);
      await new Promise(resolve=>setTimeout(resolve,1400));
      const raw=(await window.webContents.capturePage()).toPNG();
      const original=path.join(run,`${scene}.original.png`);await fs.writeFile(original,raw,{flag:'wx'});
      const svg=await window.webContents.executeJavaScript(`(${addOverlay.toString()})(${JSON.stringify(metadata)})`);
      await fs.writeFile(path.join(run,`${scene}.arrows.svg`),svg);
      await fs.writeFile(path.join(run,`${scene}.annotations.json`),JSON.stringify(metadata,null,2));
      await new Promise(resolve=>setTimeout(resolve,180));
      await fs.writeFile(path.join(output,`${scene}.png`),(await window.webContents.capturePage(metadata.clip)).toPNG());
      manifest.screenshots.push({scene,original,website:`screenshots/${scene}.png`,sha256:crypto.createHash('sha256').update(raw).digest('hex'),...metadata});
      await fs.writeFile(path.join(run,'manifest.json'),JSON.stringify(manifest,null,2));
      console.log(`Captured ${scene}; original: ${original}`);window.destroy();
    }
    console.log(`Screenshot archive: ${run}`);app.exit(0);
  }).catch(error=>{console.error(error);app.exit(1);});
}
