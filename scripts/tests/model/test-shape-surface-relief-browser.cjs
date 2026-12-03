const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');
const profile = path.resolve(
  process.env.CB_RELIEF_TEST_PROFILE || require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cb-relief-test-'))
);
if (path.dirname(profile) !== path.resolve(os.tmpdir()) || !path.basename(profile).startsWith('cb-relief-test-'))
  throw Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CB_RELIEF_TEST_PROFILE: profile };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = require('node:child_process').spawn(require('electron'), ['--no-sandbox', __filename], {
    env,
    windowsHide: true,
    stdio: 'inherit'
  });
  child.on('error', (error) => {
    console.error(error);
    process.exitCode = 1;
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
  const timeout = setTimeout(() => {
    console.error('Shape surface test timed out');
    app.exit(1);
  }, 60000);
  app
    .whenReady()
    .then(async () => {
      const win = new BrowserWindow({
        show: false,
        width: 1440,
        height: 960,
        webPreferences: { offscreen: true, backgroundThrottling: false }
      });
      const errors = [];
      win.webContents.on('console-message', (e) => {
        if (e.level === 'error' && !e.message.startsWith('Failed to load resource:')) errors.push(e.message);
      });
      await win.loadFile(path.resolve('src/index.html'));
      const result = await win.webContents.executeJavaScript(`(async () => {
      const $=s=>document.querySelector(s), wait=ms=>new Promise(r=>setTimeout(r,ms));
      const checks=[],check=(ok,message)=>{if(!ok)throw Error(message+'; '+$('#toast').textContent);checks.push(message);};
      const until=async fn=>{for(let i=0;i<250;i++){if(fn())return;await wait(20);}throw Error('Shape UI timeout');};
      await until(()=>!$('#startupCover'));
      const {state}=await import('./editor/state.js'),{WebGLSceneRenderer}=await import('./render/webgl-renderer.js');
      const {isCubeFaceCulled}=await import('./common/core/geometry-utils.js');
      const {ConfigKey,configRegistry}=await import('./common/config/app-config.js');
      configRegistry.set(ConfigKey.LANGUAGE,'zh-Hans');
      let sceneRenderer;const render=WebGLSceneRenderer.prototype.render;
      WebGLSceneRenderer.prototype.render=function(...args){if(this.canvas.id==='sceneCanvas')sceneRenderer=this;return render.apply(this,args);};
      const scene=$('#sceneCanvas');
      const key=(key,flags={})=>{scene.focus();scene.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...flags}));};
      const visibleCount=owner=>owner.toCubes().reduce((sum,cube)=>sum+Object.values(cube.faces).filter(face=>!isCubeFaceCulled(face)).length,0);
      for(const [type,beforeCount,afterCount] of [['polygon_prism',4,24],['dodecahedron',60,60],['truncated_icosahedron',120,180]]){
        if(!state.projectHomeActive)$('#newProjectTab').click();
        $('[data-home-format="bedrock_entity"]').click();$('#newModelProjectForm').requestSubmit();
        $('[data-create-shape="'+type+'"]').click();await until(()=>!!$('[data-shape-prevent-z-fighting]'));
        const owner=state.project.getNode(state.selectedUid),uid=owner.uid;
        check(owner.toCubes().length===afterCount,type+' defaults to separate surface Cubes');
        check($('[data-shape-prevent-z-fighting]').checked&&$('[data-parameter="inwardAngle"]'),type+' Z-fighting correction is enabled by default');
        $('[data-shape-prevent-z-fighting]').click();await wait(100);
        check(!owner.parameters.preventZFighting&&owner.toCubes().length===beforeCount,type+' correction can still be disabled');
        $('[data-shape-prevent-z-fighting]').click();await wait(100);
        check(owner.parameters.preventZFighting&&owner.toCubes().length===afterCount,type+' creates separate surface Cubes');
        let angle=$('[data-parameter="inwardAngle"]');
        check(angle&&Number(angle.value)===.1&&angle.classList.contains('numeric-control'),type+' inclination uses the standard number control');
        angle.value='.2';angle.dispatchEvent(new Event('input',{bubbles:true}));angle.dispatchEvent(new Event('change',{bubbles:true}));angle.blur();await wait(80);
        check(owner.parameters.inwardAngle===.2,type+' inclination updates live');
        check(sceneRenderer.getFaceQuadsForUids(new Set([uid])).length===visibleCount(owner),type+' renderer only contains exterior faces');
        key('z',{ctrlKey:true});await wait(100);
        check(state.project.getNode(uid).parameters.inwardAngle===.1,type+' angle can be undone');
        key('z',{ctrlKey:true});await wait(100);
        check(!state.project.getNode(uid).parameters.preventZFighting&&state.project.getNode(uid).toCubes().length===beforeCount,type+' decomposition toggle can be undone');
        key('Z',{ctrlKey:true,shiftKey:true});await wait(100);
        check(state.project.getNode(uid).parameters.preventZFighting,type+' decomposition toggle can be redone');
        check(state.project.getNode(uid).toCubes(state.project).every(cube=>cube.size.includes(0)),type+' single-face Cubes have zero thickness');
        $('[data-tool="vertexSnap"]').click();await wait(100);
        const count={polygon_prism:16,dodecahedron:20,truncated_icosahedron:60}[type];
        check(state.vertexSnapPoints.filter(point=>point.pointType==='vertex'&&!point.generated).length===count,type+' vertex tool shows only abstract polygon vertices');
        $('[data-action="enterSubdivisionEdit"]').click();await wait(100);
        check(state.project.getNode(state.selectedUid).type==='cube'&&state.vertexSnapPoints.filter(point=>point.pointType==='vertex').length===4,type+' subdivision editing shows the actual flat panel corners');
        $('[data-action="exitSubdivisionEdit"]').click();await wait(100);
        check(state.selectedUid===uid&&state.vertexSnapPoints.filter(point=>point.pointType==='vertex'&&!point.generated).length===count,type+' leaving subdivision restores abstract snapping');
        check(sceneRenderer.gl.getError()===sceneRenderer.gl.NO_ERROR,type+' renders without WebGL errors');
      }
      configRegistry.set(ConfigKey.LANGUAGE,'en');await wait(100);
      check($('[data-shape-prevent-z-fighting]').closest('.option-row').textContent.includes('Prevent Z-fighting'),'new controls translate to English');
      configRegistry.set(ConfigKey.LANGUAGE,'zh-Hans');key('r');await wait(300);
      const {Shape,CubeBricksProject}=await import('./model.js');
      const canvas=document.createElement('canvas'),preview=new WebGLSceneRenderer(canvas);
      const specimen=new CubeBricksProject({formatId:'bedrock_entity',elements:[new Shape({shapeType:'polygon_prism',color:'#9061c9',parameters:{radius:4,height:8,sides:8,preventZFighting:true,inwardAngle:8}})]});
      const captures={};
      for(const [name,pitch] of [['top',.65],['bottom',-.65]]){
        const camera={mode:'edit',projection:'orthographic',yaw:.6,pitch,zoom:1,target:[0,4,0],panX:0,panY:0,grid:false,wire:false,previewShade:true,renderMode:'solid',selectedUids:new Set(),captureModelOnly:true,captureWidth:512,captureHeight:512,capturePixelWidth:512,capturePixelHeight:512,cubeBirthMs:0,cubeDeathMs:0};
        preview.render(specimen,null,camera);
        const fit=preview.fitCameraToVisibleModel(specimen,camera,1,1.25);
        preview.render(specimen,null,{...camera,...fit});
        captures[name]=preview.captureImageCanvas().toDataURL('image/png').split(',')[1];
      }
      check(preview.gl.getError()===preview.gl.NO_ERROR,'independent prism caps render from above and below');
      return {checks,captures};
    })()`);
      await fs.mkdir(path.resolve('build/performance'), { recursive: true });
      await fs.writeFile(
        path.resolve('build/performance/shape-surface-relief.png'),
        (await win.webContents.capturePage()).toPNG()
      );
      if (errors.length) throw Error(errors.join('\n'));
      for (const [name, png] of Object.entries(result.captures))
        await fs.writeFile(path.resolve('build/performance/prism-relief-' + name + '.png'), Buffer.from(png, 'base64'));
      console.log('Shape surface UI:', JSON.stringify(result.checks));
      clearTimeout(timeout);
      app.exit(0);
    })
    .catch((error) => {
      console.error(error);
      clearTimeout(timeout);
      app.exit(1);
    });
}
