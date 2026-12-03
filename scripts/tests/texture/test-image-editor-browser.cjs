const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');
const profile = path.resolve(
  process.env.CB_IMAGE_TEST_PROFILE || require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cb-image-test-'))
);
if (path.dirname(profile) !== path.resolve(os.tmpdir()) || !path.basename(profile).startsWith('cb-image-test-'))
  throw Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CB_IMAGE_TEST_PROFILE: profile };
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
    console.error('Image test timed out');
    app.exit(1);
  }, 60000);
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
      win.webContents.on('console-message', (e) => {
        if (e.level === 'error' && !e.message.startsWith('Failed to load resource:')) failures.push(e.message);
      });
      await win.loadFile(path.resolve('src/index.html'));
      let result;
      try {
        result = await win.webContents.executeJavaScript(`(async () => {
      const $ = s => document.querySelector(s), wait = ms => new Promise(r => setTimeout(r, ms));
      const checks = [], check = (name, ok) => { if (!ok) throw Error(name + '; ' + $('#toast').textContent); checks.push(name); };
      const until = async (fn, name) => { for (let i=0;i<250;i++) { if (fn()) return; await wait(20); } throw Error(name); };
      await until(() => !$('#startupCover'), 'startup');
      const { state } = await import('./editor/state.js');
      const { pendingPaintCommit } = await import('./paint/commit-order.js');
      const { loadRaster } = await import('./common/core/texture-features.js');
      const entry = $('[data-home-format="image"]'); check('image entry unlocked', entry && !entry.disabled);
      entry.click(); $('#newModelTextureWidth').value = 8; $('#newModelTextureHeight').value = 8;
      $('#newModelProjectForm').requestSubmit();
      await until(() => state.project.formatId === 'image' && $('#textureCanvas').width === 8, 'create image');
      await wait(250);
      check('paint-only empty model', state.mode === 'paint' && !state.project.elements.length && !state.project.groups.length);
      check('initial transparent texture', state.textureAssets.length === 1 && !$('#textureCanvas').getContext('2d').getImageData(0,0,8,8).data.some(v => v));
      check('central editor', !!$('#texturePreview').closest('.image-editor-host') && $('#texturePreview').clientWidth > 700 && $('#texturePreview').clientHeight > 500);
      check('editor uses entire left area', Math.abs($('#texturePreview').getBoundingClientRect().left-$('.workspace').getBoundingClientRect().left)<1 && Math.abs($('#texturePreview').getBoundingClientRect().right-$('[data-dock-zone="right"]').getBoundingClientRect().left)<2);
      check('preview fills main viewport height', Math.abs($('#texturePreview').clientHeight-$('.viewport-panel').clientHeight)<2 && $('#texturePreview').clientHeight>500);
      check('image docks', ['imagePicker','imageLayers','imagePalette','imageTextures'].every(id => !$('[data-panel="'+id+'"]').hidden));
      check('stacked content', $('#textureList').closest('[data-panel]').dataset.panel === 'imageTextures' && $('#paletteRows').closest('[data-panel]').dataset.panel === 'imagePalette');
      const imageTab = $('.project-tab.active').dataset.projectTab; let project = state.project, asset = state.textureAssets[0];
      const preview = $('#texturePreview'); preview.setPointerCapture=()=>{}; preview.hasPointerCapture=()=>false;
      const point = (x,y) => { const r=$('#textureCanvas').getBoundingClientRect(); return [r.left+(x+.5)/8*r.width,r.top+(y+.5)/8*r.height]; };
      const pointer = (type,p,flags={}) => preview.dispatchEvent(new PointerEvent(type,{bubbles:true,cancelable:true,pointerId:7,pointerType:'mouse',button:0,buttons:type==='pointerup'?0:1,clientX:p[0],clientY:p[1],...flags}));
      const dab = async (x,y) => { const p=point(x,y); pointer('pointerdown',p); pointer('pointerup',p); await pendingPaintCommit(state.project); await wait(60); };
      const pixel = async(x,y) => { const raster=await loadRaster(asset.layers.find(l=>l.uid===asset.activeLayerUid)?.source||asset.source); const c=document.createElement('canvas'); c.width=8;c.height=8;c.getContext('2d').drawImage(raster,0,0);return [...c.getContext('2d').getImageData(x,y,1,1).data]; };
      Object.assign(state,{alphaLock:false,paintIgnoreTransparent:false,paintBrushSize:1,paintBrushShape:'square',paintBrushAa:false,paintBrushDepth:0,paintBrushOpacity:100,paintColor:'#ff0000'});
      $('[data-tool="brush"]').click(); await dab(2,3);
      check('single image painting', (await pixel(2,3)).join() === '255,0,0,255');
      const originalRect=$('#textureCanvas').getBoundingClientRect(), originalView={...state.textureView};
      $('#imageTileToggle').click(); await wait(150);
      const tiledRect=$('#textureCanvas').getBoundingClientRect();
      check('tiling expands outwards without shrinking or moving centre', ['left','top','width','height'].every(key=>Math.abs(originalRect[key]-tiledRect[key])<.01) && JSON.stringify(originalView)===JSON.stringify(state.textureView));
      check('3x3 stays original size', $('#textureCanvas').width===8 && $('#textureCanvas').height===8 && state.textureAssets.length===1);
      for(let i=0;i<12;i++) preview.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,ctrlKey:true,deltaY:100,clientX:(tiledRect.left+tiledRect.right)/2,clientY:(tiledRect.top+tiledRect.bottom)/2}));
      await wait(80);
      check('Ctrl zoom reveals the eight outer areas', $('#textureCanvas').getBoundingClientRect().height*3<preview.clientHeight);
      await dab(10,4); check('right tile maps to source', (await pixel(2,4)).join()==='255,0,0,255');
      await dab(-7,2); check('left tile maps to source', (await pixel(1,2)).join()==='255,0,0,255');
      state.paintBrushSize=2; state.paintColor='#00ff00'; await dab(7,5);
      check('brush crosses normal seam', (await pixel(7,5))[1]===255 && (await pixel(0,5))[1]===255);
      $('#imageRotateTilesToggle').click(); await wait(100); state.paintBrushSize=1; state.paintColor='#0000ff';
      await dab(8,3); check('clockwise tile inverse sampling', (await pixel(3,7))[2]===255);
      state.paintBrushSize=2; state.paintColor='#ff00ff'; await dab(7,1);
      check('brush crosses rotated seam', (await pixel(7,1)).join()==='255,0,255,255' && (await pixel(1,7)).join()==='255,0,255,255');
      const p=point(4,4); pointer('pointermove',p,{buttons:0}); await wait(80);
      check('footprint visible in tiled editor', !$('#textureBrushCursor').hidden && !!$('#textureBrushCursor path').getAttribute('d'));
      preview.focus();
      const key = (key, flags={}) => preview.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...flags}));
      key('z',{ctrlKey:true}); await wait(140); asset=state.textureAssets[0]; project=state.project;
      check('cross-seam stroke undoes atomically', (await pixel(7,1))[3]===0 && (await pixel(1,7))[3]===0);
      key('Z',{ctrlKey:true,shiftKey:true}); await wait(180); asset=state.textureAssets[0]; project=state.project;
      check('cross-seam redo restores both sides', (await pixel(7,1)).join()==='255,0,255,255' && (await pixel(1,7)).join()==='255,0,255,255');
      const { imageSourcePoint }=await import('./texture/image/image-tiling.js'); state.paintBrushSize=1;
      for(let row=-1;row<=1;row++)for(let col=-1;col<=1;col++) {
        const x=col*8+6,y=row*8+2, expected=imageSourcePoint(state.project,[x,y],8,8);
        state.paintColor='#16c98b'; await dab(x,y);
        check('paint rotated tile '+col+','+row,(await pixel(...expected)).join()==='22,201,139,255');
      }
      $('[data-tool="eyedropper"]').click(); await dab(8,3); check('eyedropper samples rotated copy', state.paintColor.toLowerCase()==='#0000ff');
      $('[data-tool="paintSelection"]').click(); state.paintSelectionMode='rectangle';
      const a=point(7.6,2.6), b=point(9.4,4.4); pointer('pointerdown',a); pointer('pointermove',b); pointer('pointerup',b); await wait(120);
      const mask=state.paintSelection.masks.get(asset._uid);
      check('rotated-copy rectangle selects source pixels', mask?.pixels[7*8+3] && mask?.pixels[6*8+4]);
      $('#paintSelectionClear').click();
      state.paintBucketScope='color'; state.paintBucketSingleFace=true;
      $('[data-tool="fill"]').click(); state.paintColor='#ff8800';
      check('image bucket has three independent choices', [...$('#imageBucketScope').options].map(o=>o.value).join()==='all,color,contiguous' && !$('#imageBucketScopeControl').hidden && $('#paintBucketScopeControl').hidden && $('#paintBucketSingleFaceControl').hidden);
      check('image bucket uses themed dropdown',getComputedStyle($('#imageBucketScope')).appearance==='base-select' && [...$('#imageBucketScope').options].every(o=>!o.textContent.includes('ui.')));
      await dab(-6,4); check('image bucket fills layer without model faces', (await pixel(0,0)).join()==='255,136,0,255');
      const {ConfigKey,configRegistry}=await import('./common/config/app-config.js');
      const setImageBucket=value=>{ $('#imageBucketScope').value=value; $('#imageBucketScope').dispatchEvent(new Event('change',{bubbles:true})); };
      const redPattern=async()=>{ $('[data-tool="brush"]').click(); state.paintBrushSize=1; state.paintColor='#ff0000'; for(const p of [[1,1],[2,1],[2,2],[3,3],[6,6]])await dab(...p); $('[data-tool="fill"]').click(); };
      await redPattern(); setImageBucket('contiguous'); state.paintColor='#00ffff'; await dab(1,1);
      check('connected color fills only four-connected region', (await Promise.all([[1,1],[2,1],[2,2]].map(p=>pixel(...p)))).every(p=>p.join()==='0,255,255,255') && (await pixel(3,3)).join()==='255,0,0,255' && (await pixel(6,6)).join()==='255,0,0,255');
      await redPattern(); setImageBucket('color'); state.paintColor='#357deb'; await dab(1,1);
      check('color fill reaches disconnected matching pixels', (await Promise.all([[1,1],[2,1],[2,2],[3,3],[6,6]].map(p=>pixel(...p)))).every(p=>p.join()==='53,125,235,255') && (await pixel(0,0)).join()==='255,136,0,255');
      state.paintColor='#fa32c8'; const seed=point(1,1); pointer('pointerdown',seed); setImageBucket('contiguous'); pointer('pointerup',seed); await pendingPaintCommit(state.project); await wait(60);
      check('queued bucket keeps starting scope', (await pixel(6,6)).join()==='250,50,200,255');
      check('image bucket persists independently', configRegistry.get(ConfigKey.PAINT_IMAGE_BUCKET_SCOPE)==='contiguous' && state.paintImageBucketScope==='contiguous' && state.paintBucketScope==='color' && state.paintBucketSingleFace===true);
      state.paintToolSettings.fill.erase=true;
      const island=point(6,6); pointer('pointerdown',seed); pointer('pointermove',island); pointer('pointerup',island);
      await pendingPaintCommit(state.project); await wait(60);
      check('erase bucket acts only once during a held drag', (await pixel(1,1))[3]===0 && (await pixel(2,2))[3]===0 && (await pixel(3,3))[3]===255 && (await pixel(6,6))[3]===255);
      await dab(6,6); check('next erase bucket click is independent', (await pixel(6,6))[3]===0);
      state.paintToolSettings.fill.erase=false; state.paintColor='#fa32c8';
      pointer('pointerdown',seed); pointer('pointermove',island); pointer('pointerup',island);
      await pendingPaintCommit(state.project); await wait(60);
      check('non-erasing bucket can still fill while dragging', (await pixel(1,1))[3]===255 && (await pixel(6,6))[3]===255);
      $('[data-tool="gradient"]').click(); Object.assign(state,{paintGradientMode:'face',paintGradientStart:'#000000',paintGradientEnd:'#ffffff',paintGradientStartAlpha:100,paintGradientEndAlpha:100});
      await dab(1,1); await dab(6,6); check('image gradient works without UV faces', (await pixel(1,1))[0] < (await pixel(6,6))[0]);
      const before=asset.source;
      const { standaloneTextureImage }=await import('./texture/assets/file-controller.js');
      const exported=await loadRaster((await standaloneTextureImage(asset)).source);
      check('PNG export keeps original dimensions', exported.width===8 && exported.height===8);
      const { CubeBricksProject }=await import('./model.js');
      const restored=new CubeBricksProject(JSON.parse(JSON.stringify(state.project)));
      check('image project settings survive serialization',restored.formatId==='image' && restored.formatData.imageEditor.tiled && restored.formatData.imageEditor.rotated && !restored.elements.length);
      const exportButton=$('[data-action="export"]'); exportButton.click(); await wait(40);
      check('image exports PNG and project', !!$('.project-export-dialog [value="png"]') && !$('.project-export-dialog [value="bbmodel"]'));
      $('.project-export-dialog').close();
      const departingBitmap=$('.image-tile-preview');
      $('#newProjectTab').click(); await wait(50);
      check('home releases image preview', !departingBitmap.isConnected && departingBitmap.hidden && departingBitmap.width===1 && departingBitmap.height===1);
      $('[data-home-format="bedrock_entity"]').click(); $('#newModelProjectForm').requestSubmit(); await wait(180);
      check('model layout restored', state.project.formatId==='bedrock_entity' && $('#texturePreview').closest('[data-panel]').dataset.panel==='texture' && $('#inspector').closest('[data-panel]').dataset.panel==='inspector');
      $('.mode-tab[data-mode="paint"]').click(); $('[data-tool="fill"]').click(); await wait(40);
      check('model bucket retains its choices and face restriction', $('#paintBucketScope').value==='color' && !$('#paintBucketScopeControl').hidden && !$('#paintBucketSingleFaceControl').hidden && $('#paintBucketSingleFace').checked && $('#imageBucketScopeControl').hidden && [...$('#paintBucketScope').options].map(o=>o.value).join()==='face,element,color,contiguous');
      $('#paintBucketScope').value='element'; $('#paintBucketScope').dispatchEvent(new Event('change',{bubbles:true}));
      check('image tile preview does not leak into model texture panel', !$('#texturePreview .image-tile-preview'));
      const modelTab=$('.project-tab.active').dataset.projectTab;
      $('[data-project-tab="'+imageTab+'"]').click(); await wait(150);
      check('image state isolated and retained', state.project===project && state.project.formatData.imageEditor.rotated && $('#texturePreview').closest('.image-editor-host') && asset.source===before);
      $('[data-tool="fill"]').click();
      check('model bucket changes leave image preference intact', $('#imageBucketScope').value==='contiguous' && state.paintImageBucketScope==='contiguous' && state.paintBucketScope==='element' && $('#paintBucketSingleFaceControl').hidden);
      $('#imageTileToggle').click(); $('[data-tool="brush"]').click(); await wait(100);
      state.paintBrushSize=1; state.paintColor='#ef371d';
      $('#imageSymmetryXToggle').click(); await dab(1,2);
      check('left-right painting symmetry',(await pixel(1,2)).join()==='239,55,29,255' && (await pixel(6,2)).join()==='239,55,29,255');
      $('#imageSymmetryXToggle').click(); $('#imageSymmetryYToggle').click(); state.paintColor='#357deb'; await dab(2,1);
      check('up-down painting symmetry',(await pixel(2,1)).join()==='53,125,235,255' && (await pixel(2,6)).join()==='53,125,235,255');
      $('#imageSymmetryXToggle').click(); state.paintColor='#43ad67'; await dab(1,1);
      check('mirror switches combine', (await Promise.all([[1,1],[6,1],[1,6],[6,6]].map(p=>pixel(...p)))).every(p=>p.join()==='67,173,103,255'));
      $('#imageSymmetryXToggle').click(); $('#imageSymmetryYToggle').click(); $('#imageSymmetryRadialToggle').click(); state.paintColor='#da4cb1'; await dab(1,2);
      check('four-way spiral paints quarter turns', (await Promise.all([[1,2],[5,1],[6,5],[2,6]].map(p=>pixel(...p)))).every(p=>p.join()==='218,76,177,255'));
      $('#imageSymmetryXToggle').click(); state.paintBrushSize=2; state.paintColor='#16c98b'; await dab(3,3);
      state.paintBrushErase=true; state.paintBrushOpacity=50; await dab(3,3); state.paintBrushErase=false; state.paintBrushOpacity=100;
      check('overlapping even symmetry erases once per stroke', (await Promise.all([[3,3],[4,3],[3,4],[4,4]].map(p=>pixel(...p)))).every(p=>p[3]===128));
      const erasedSource=asset.source; preview.focus(); key('z',{ctrlKey:true}); await wait(150); asset=state.textureAssets[0]; project=state.project;
      check('all symmetric copies undo together', (await Promise.all([[3,3],[4,3],[3,4],[4,4]].map(p=>pixel(...p)))).every(p=>p[3]===255));
      key('Z',{ctrlKey:true,shiftKey:true}); await wait(150); asset=state.textureAssets[0]; project=state.project;
      check('all symmetric copies redo together', asset.source===erasedSource);
      $('#imageSymmetryRadialToggle').click(); $('#imageTileToggle').click(); state.paintColor='#13a7d8'; await dab(7,1);
      check('symmetry maps after rotated seam sampling', (await Promise.all([[7,1],[0,1],[1,7],[6,7]].map(p=>pixel(...p)))).every(p=>p.join()==='19,167,216,255'));
      pointer('pointermove',point(1,2),{buttons:0}); await wait(80);
      check('symmetric brush footprints are previewed', !$('#textureBrushCursor').hidden && ($('#textureBrushCursor path').getAttribute('d').match(/M/g)||[]).length>=8);
      check('bottom symmetry switches are translated', ['imageSymmetryXToggle','imageSymmetryYToggle','imageSymmetryRadialToggle'].every(id=>!$('#'+id).parentElement.textContent.includes('ui.')));
      const symmetryRestored=new CubeBricksProject(JSON.parse(JSON.stringify(state.project)));
      check('symmetry options are saved in image project',symmetryRestored.formatData.imageEditor.symmetryX && !symmetryRestored.formatData.imageEditor.symmetryY && !symmetryRestored.formatData.imageEditor.symmetryRadial);
      for (const settings of [
        {tiled:true,rotated:false,pixelGrid:false,symmetryRadial:false},
        {tiled:true,rotated:true,pixelGrid:false,symmetryRadial:false},
        {tiled:false,rotated:false,pixelGrid:true,symmetryRadial:false},
        {tiled:false,rotated:false,pixelGrid:false,symmetryRadial:true}
      ]) {
        const id=JSON.stringify(settings);
        state.project.formatData.imageEditor={...state.project.formatData.imageEditor,...settings};
        window.dispatchEvent(new Event('cubebricks:texture-change')); await wait(60);
        const bitmap=$('.image-tile-preview');
        check('image owns tile preview '+id, !!bitmap && !!bitmap.closest('.image-editor-host'));
        window.dispatchEvent(new Event('cubebricks:texture-view-change'));
        $('[data-project-tab="'+modelTab+'"]').click(); await wait(60);
        check('switch releases tile preview '+id, !bitmap.isConnected && bitmap.hidden && bitmap.width===1 && bitmap.height===1 && !$('#texturePreview .image-tile-preview'));
        for (const mode of ['paint','animate','edit']) {
          $('.mode-tab[data-mode="'+mode+'"]').click(); await wait(30);
          check('model '+mode+' keeps original preview '+id, !$('#texturePreview .image-tile-preview') && !$('#texturePreview').classList.contains('image-tiles-active') && state.textureAssets.length===0);
        }
        $('[data-project-tab="'+imageTab+'"]').click(); await wait(60);
        check('return restores image preview '+id, $('.image-tile-preview')===bitmap && bitmap.hidden===!(settings.tiled||settings.pixelGrid));
      }
      return { checks };
    })()`);
      } finally {
        await fs.mkdir('build/image-editor', { recursive: true });
        await fs.writeFile('build/image-editor/editor.png', (await win.webContents.capturePage()).toPNG());
      }
      if (failures.length) throw Error(failures.join('\n'));
      console.log(JSON.stringify(result, null, 2));
      clearTimeout(timer);
      win.destroy();
      app.exit(0);
    })
    .catch((e) => {
      console.error(e);
      app.exit(1);
    });
}
