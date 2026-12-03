const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');
const directory = path.resolve(
  process.env.CUBEBRICKS_PARTICLE_EDITOR_PROFILE ||
    require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cubebricks-particle-editor-'))
);
if (
  path.dirname(directory) !== path.resolve(os.tmpdir()) ||
  !path.basename(directory).startsWith('cubebricks-particle-editor-')
)
  throw Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CUBEBRICKS_PARTICLE_EDITOR_PROFILE: directory };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = require('node:child_process').spawn(require('electron'), ['--no-sandbox', __filename], {
    env,
    windowsHide: true,
    stdio: 'inherit'
  });
  child.once('error', (error) => {
    console.error(error);
    process.exitCode = 1;
  });
  child.once('exit', async (code) => {
    await fs.rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    process.exitCode = code ?? 1;
  });
} else {
  const { app, BrowserWindow } = require('electron');
  app.setPath('userData', directory);
  app.setPath('sessionData', directory);
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch('enable-unsafe-swiftshader');
  const timer = setTimeout(() => {
    console.error('Particle editor timed out');
    app.exit(1);
  }, 45000);
  app
    .whenReady()
    .then(async () => {
      const failures = [];
      const win = new BrowserWindow({
        show: false,
        width: 1440,
        height: 1000,
        webPreferences: { offscreen: true, backgroundThrottling: false }
      });
      win.webContents.on('console-message', (event) => {
        if (event.level === 'error' && !event.message.startsWith('Failed to load resource:')) {
          failures.push(event.message);
          console.error(event.message);
        }
      });
      await win.loadFile(path.resolve('src/index.html'));
      const checks = await win.webContents.executeJavaScript(`(async()=>{
      const $=s=>document.querySelector(s),wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
      const checks={},check=(id,ok)=>{checks[id]=!!ok;if(!ok)throw Error(id+'; '+$('#toast').textContent)};
      for(let i=0;i<250&&$('#startupCover');i++)await wait(20);
      const {state}=await import('./editor/state.js');
      const {configRegistry,ConfigKey}=await import('./common/config/app-config.js');configRegistry.set(ConfigKey.LANGUAGE,'zh-Hans');
      const home=$('[data-home-format="bedrock_particle"]');check('homeEntry',!!home&&!home.disabled);
      check('providedIcon',getComputedStyle(home.querySelector('.ui-mask-icon')).maskImage.includes('particle.svg'));
      home.click();await wait(180);
      check('particleFormat',state.project.formatId==='bedrock_particle'&&state.mode==='particle');
      check('emptyProject',state.project.elements.length===0&&state.textureAssets.length===0&&!state.project.formatData.particleEditor.textureSource);
      check('ninePages',document.querySelectorAll('[data-particle-page]').length===9);
      const visibleDocks=[...document.querySelectorAll('.dock-panel')].filter(el=>!el.hidden&&getComputedStyle(el).display!=='none');
      check('onlyParticleDock',visibleDocks.length===1&&visibleDocks[0].dataset.panel==='particleEditor');
      check('noModelTools',getComputedStyle($('.tool-strip')).display==='none'&&getComputedStyle($('.workspace-options-bar')).display==='none');
      const viewport=$('#viewport').getBoundingClientRect();
      check('viewportOnRight',viewport.left>350&&viewport.width>800&&viewport.height>700);
      const content=$('#particlePageContent');
      window.particleEditorTest={state,checks,check,$,wait,page:id=>{$('[data-particle-page="'+id+'"]').click()},input:(id,value)=>{
        const field=content.querySelector('[data-particle-field="'+id+'"]');field.focus();field.value=value;field.dispatchEvent(new Event(field.tagName==='SELECT'?'change':'input',{bubbles:true}));field.blur();field.dispatchEvent(new FocusEvent('focusout',{bubbles:true}));
      }};
      const t=window.particleEditorTest;
      check('noSpritePresets',!content.querySelector('img')&&!content.textContent.includes('Sprite'));
      content.querySelector('[data-particle-choice="quickShape"][data-value="ring"]').click();
      t.input('quickSpeed','3');check('quickSetupWritesFields',state.project.formatData.particleEditor.values.shapeMode==='disc'&&state.project.formatData.particleEditor.values.speed==='3');
      t.page('emitter');check('conditionalFields',!!content.querySelector('[data-particle-field="planeNormal"]'));
      t.input('shapeMode','box');check('shapeSwitch',!!content.querySelector('[data-particle-field="shapeSize"]')&&!content.querySelector('[data-particle-field="planeNormal"]'));
      t.page('file');t.input('identifier','demo:my_particle');
      t.input('identifier','demo:changed');
      $('[data-action="undo"]').click();await wait(80);
      check('undoUpdatesFields',state.project.formatData.particleEditor.values.identifier==='demo:my_particle'&&content.querySelector('[data-particle-field="identifier"]').value==='demo:my_particle');
      $('[data-action="redo"]').click();await wait(80);
      check('redoUpdatesFields',state.project.formatData.particleEditor.values.identifier==='demo:changed');
      t.input('identifier','demo:my_particle');
      t.page('variables');content.querySelector('[data-particle-add="curves"]').click();
      check('curveCanBeAdded',state.project.formatData.particleEditor.curves.length===1&&!!content.querySelector('[data-particle-collection="curves"]'));
      t.page('events');content.querySelector('[data-particle-add="events"]').click();check('eventCanBeAdded',state.project.formatData.particleEditor.events.length===1);
      content.querySelector('[data-particle-remove="events"]').click();check('eventCanBeRemoved',!state.project.formatData.particleEditor.events.length);
      t.page('texture');check('emptyCheckerboard',!!content.querySelector('.particle-texture-preview')&&!content.querySelector('img'));
      check('checkerDoesNotCoverTabs',content.querySelector('.particle-texture-preview').getBoundingClientRect().top>$('#particlePageTabs').getBoundingClientRect().bottom);
      t.input('uvMode','flipbook');check('flipbookFields',!!content.querySelector('[data-particle-field="textureFps"]'));
      content.scrollTop=120;const scroll=content.scrollTop;
      t.input('uvMode','static');check('propertyChangeKeepsScroll',content.scrollTop===Math.min(scroll,content.scrollHeight-content.clientHeight));
      const canvas=document.createElement('canvas');canvas.width=2;canvas.height=2;
      const pixel=canvas.getContext('2d');pixel.fillStyle='#9061c9';pixel.fillRect(0,0,2,2);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve));
      const textures=new DataTransfer();textures.items.add(new File([blob],'custom.png',{type:'image/png'}));
      $('#particleTextureInput').files=textures.files;$('#particleTextureInput').dispatchEvent(new Event('change',{bubbles:true}));await wait(80);
      check('customTextureImport',!!content.querySelector('img')&&state.project.formatData.particleEditor.values.texturePath==='textures/particle/custom');
      content.querySelector('[data-particle-clear-texture]').click();
      check('customTextureRemove',!content.querySelector('img')&&!state.project.formatData.particleEditor.textureSource);
      $('#sceneCanvas').dispatchEvent(new KeyboardEvent('keydown',{key:'c',bubbles:true}));check('noCubeShortcut',!state.project.elements.length);
      $('#sceneCanvas').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2}));check('noModelContextMenu',$('#contextMenu').hidden);
      window.particleEditorTest.saved=state.project.serialize();
      const {CubeBricksProject}=await import('./model.js');const restored=new CubeBricksProject(JSON.parse(window.particleEditorTest.saved));
      check('fieldsSerialize',restored.formatData.particleEditor.values.identifier==='demo:my_particle'&&restored.formatData.particleEditor.curves.length===1);
      return checks;
    })()`);
      const output = path.resolve('build/particle-editor');
      await fs.mkdir(output, { recursive: true });
      for (const page of [
        'setup',
        'file',
        'emitter',
        'motion',
        'appearance',
        'texture',
        'lifetime',
        'events',
        'variables'
      ]) {
        await win.webContents.executeJavaScript(`particleEditorTest.page('${page}')`);
        await new Promise((resolve) => setTimeout(resolve, 60));
        await fs.writeFile(path.join(output, page + '.png'), (await win.webContents.capturePage()).toPNG());
        const layout = await win.webContents.executeJavaScript(
          `(()=>{const root=document.querySelector('#particlePageContent');return {width:root.clientWidth,scrollWidth:root.scrollWidth,groups:root.querySelectorAll('details').length}})()`
        );
        if (layout.scrollWidth > layout.width + 2)
          throw Error('Horizontal overflow in ' + page + ': ' + JSON.stringify(layout));
      }
      Object.assign(
        checks,
        await win.webContents.executeJavaScript(`(async()=>{
      const t=particleEditorTest,{configRegistry,ConfigKey}=await import('./common/config/app-config.js');
      configRegistry.set(ConfigKey.LANGUAGE,'en');await t.wait(50);t.page('emitter');
      t.check('englishPages',document.querySelector('#particlePageContent h3').textContent==='Emitter');
      configRegistry.set(ConfigKey.LANGUAGE,'zh-Hans');t.page('setup');await t.wait(50);
      t.check('simplifiedLabels',document.querySelector('#particlePageContent summary').textContent==='形状与运动');
      return t.checks;
    })()`)
      );
      Object.assign(
        checks,
        await win.webContents.executeJavaScript(`(async()=>{
      const t=particleEditorTest,{$,state,wait,check}=t;
      $('#newProjectTab').click();$('[data-home-format="bedrock_entity"]').click();$('#newModelProjectForm').requestSubmit();await wait(100);
      check('normalProjectRestoresMode',state.mode==='edit'&&getComputedStyle($('.tool-strip')).display!=='none');
      check('normalProjectHasNoParticlePanel',$('[data-panel="particleEditor"]').hidden);
      const transfer=new DataTransfer();transfer.items.add(new File([t.saved],'particle.cbmodel',{type:'application/json'}));$('#fileInput').files=transfer.files;$('#fileInput').dispatchEvent(new Event('change',{bubbles:true}));await wait(120);
      check('cbmodelReopensParticle',state.project.formatId==='bedrock_particle'&&state.mode==='particle'&&state.project.formatData.particleEditor.values.identifier==='demo:my_particle');
      const {WebGLSceneRenderer}=await import('./render/webgl-renderer.js');
      const drawParticles=WebGLSceneRenderer.prototype.drawAnimationParticles;
      WebGLSceneRenderer.prototype.drawAnimationParticles=function(...args){if(this.canvas===$('#sceneCanvas'))t.renderer=this;return drawParticles.apply(this,args)};
      const native={format_version:'1.10.0',particle_effect:{description:{identifier:'test:import_preview',basic_render_parameters:{material:'particles_blend',texture:'textures/particle/custom'}},
        components:{'minecraft:emitter_rate_instant':{num_particles:1},'minecraft:emitter_lifetime_once':{active_time:1},
          'minecraft:emitter_shape_point':{offset:[0,.5,0],direction:[0,1,0]},'minecraft:particle_initial_speed':.25,
          'minecraft:particle_lifetime_expression':{max_lifetime:10},'minecraft:particle_appearance_billboard':{size:[.2,.2],facing_camera_mode:'lookat_xyz'},
          'custom:retained':{value:42}},events:{keep:{sequence:[{expression:'v.keep = 1;'}]}}}};
      const draft=structuredClone(native);draft.particle_effect.description.identifier='';
      const draftFile=new DataTransfer();draftFile.items.add(new File([JSON.stringify(draft)],'unnamed.particle.json',{type:'application/json'}));
      $('#fileInput').files=draftFile.files;$('#fileInput').dispatchEvent(new Event('change',{bubbles:true}));await wait(150);
      check('unnamedParticleOpensProject',state.project.formatId==='bedrock_particle'&&state.project.name==='unnamed'&&state.mode==='particle');
      check('unnamedParticleGetsFilenameIdentifier',state.project.formatData.particleEditor.values.identifier==='cubebricks:unnamed');
      check('unnamedParticleKeepsComponents',state.project.formatData.particleEditor.sourceDocument.particle_effect.components['custom:retained'].value===42);
      const particleFile=new DataTransfer();particleFile.items.add(new File([JSON.stringify(native)],'native.particle.json',{type:'application/json'}));
      $('#fileInput').files=particleFile.files;$('#fileInput').dispatchEvent(new Event('change',{bubbles:true}));await wait(150);
      check('nativeParticleJsonOpensProject',state.project.formatId==='bedrock_particle'&&state.project.name==='native'&&state.mode==='particle');
      check('nativeFieldsInPages',state.project.formatData.particleEditor.values.spawnAmount==='1'&&state.project.formatData.particleEditor.values.maxAge==='10');
      check('nativeUnknownDataRetained',state.project.formatData.particleEditor.sourceDocument.particle_effect.components['custom:retained'].value===42);
      check('transportVisible',!$('#particlePlayback').hidden&&$('#particlePlayPause').getAttribute('aria-pressed')==='false');
      t.page('texture');
      const sprite=document.createElement('canvas');sprite.width=sprite.height=4;const brush=sprite.getContext('2d');brush.fillStyle='#ff0000';brush.fillRect(0,0,4,4);
      const spriteBlob=await new Promise(resolve=>sprite.toBlob(resolve));const spriteFiles=new DataTransfer();spriteFiles.items.add(new File([spriteBlob],'sprite.png',{type:'image/png'}));
      $('#particleTextureInput').files=spriteFiles.files;$('#particleTextureInput').dispatchEvent(new Event('change',{bubbles:true}));await wait(180);
      const renderer=t.renderer,preview=renderer.particleEditorPreview;
      renderer.render(state.project,null,renderer.lastCameraInput);const gl=renderer.gl,canvas=$('#sceneCanvas'),pixels=new Uint8Array(canvas.width*canvas.height*4);
      gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);let red=0;
      for(let i=0;i<pixels.length;i+=4)if(pixels[i]>200&&pixels[i+1]<15&&pixels[i+2]<15&&pixels[i+3]>200)red++;
      check('nativeParticleDrawsInMainViewport',red>100);
      const history=state.history.length;
      $('#particlePlayPause').click();await wait(150);check('playAdvancesSimulation',preview.system.time>0);
      check('playingUsesPauseSvg',getComputedStyle($('#particlePlayPause span')).maskImage.includes('pause.svg'));
      $('#particlePlayPause').click();const time=preview.system.time,positions=JSON.stringify([...preview.particles()]);await wait(120);
      check('pauseFreezesSimulation',preview.system.time===time&&JSON.stringify([...preview.particles()])===positions);
      $('#particlePlayPause').click();await wait(120);check('resumeContinuesSimulation',preview.system.time>time);
      check('transportDoesNotCreateHistory',state.history.length===history);
      const nativeTab=$('[data-project-tab][aria-selected="true"]').dataset.projectTab;
      $('#newProjectTab').click();$('[data-home-format="bedrock_particle"]').click();await wait(80);
      check('newParticlePlaybackIndependent',$('#particlePlayPause').getAttribute('aria-pressed')==='false');
      $('[data-project-tab="'+nativeTab+'"]').click();await wait(100);
      check('particleTabRemembersPlayback',$('#particlePlayPause').getAttribute('aria-pressed')==='true');
      $('#particlePlayPause').click();await wait(60);
      check('pauseAfterTabSwitch',!preview.playing(state.project)&&$('#particlePlayPause').getAttribute('aria-pressed')==='false');
      check('particlePreviewHasNoWebglErrors',gl.getError()===gl.NO_ERROR);
      return t.checks;
    })()`)
      );
      if (failures.length) throw Error(failures.join('\n'));
      await fs.writeFile(path.join(output, 'imported-preview.png'), (await win.webContents.capturePage()).toPNG());
      await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(checks, null, 2));
      console.log(JSON.stringify(checks));
      clearTimeout(timer);
      app.exit(0);
    })
    .catch((error) => {
      console.error(error);
      clearTimeout(timer);
      app.exit(1);
    });
}
