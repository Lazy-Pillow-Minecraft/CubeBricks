const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');
const profile = path.resolve(
  process.env.CB_RESOURCE_TEST_PROFILE || require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cb-resource-test-'))
);
if (path.dirname(profile) !== path.resolve(os.tmpdir()) || !path.basename(profile).startsWith('cb-resource-test-'))
  throw Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CB_RESOURCE_TEST_PROFILE: profile };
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
  const timeout = setTimeout(() => {
    console.error('Project resource test timed out');
    app.exit(1);
  }, 90000);
  app
    .whenReady()
    .then(async () => {
      const win = new BrowserWindow({
        show: false,
        width: 1200,
        height: 850,
        webPreferences: { offscreen: true, backgroundThrottling: false }
      });
      const errors = [];
      win.webContents.on('console-message', (e) => {
        if (e.level === 'error' && !e.message.startsWith('Failed to load resource:')) errors.push(e.message);
      });
      await win.loadFile(path.resolve('src/index.html'));
      win.webContents.debugger.attach('1.3');
      const evaluate = (code) => win.webContents.executeJavaScript(code);
      await evaluate(`(async () => {
      while(document.querySelector('#startupCover')) await new Promise(r=>setTimeout(r,20));
      window.resourceAudit = { buffers: new Set(), textures: new Set(), workers: new Set(), closed: [] };
      for(const type of [WebGLRenderingContext,WebGL2RenderingContext]) {
        const create=type.prototype.createBuffer, remove=type.prototype.deleteBuffer;
        type.prototype.createBuffer=function(){const buffer=create.call(this);resourceAudit.buffers.add(buffer);return buffer;};
        type.prototype.deleteBuffer=function(buffer){resourceAudit.buffers.delete(buffer);return remove.call(this,buffer);};
        const createTexture=type.prototype.createTexture,deleteTexture=type.prototype.deleteTexture;
        type.prototype.createTexture=function(){const texture=createTexture.call(this);resourceAudit.textures.add(texture);return texture;};
        type.prototype.deleteTexture=function(texture){resourceAudit.textures.delete(texture);return deleteTexture.call(this,texture);};
      }
      const NativeWorker=Worker;
      window.Worker=class extends NativeWorker {
        constructor(...args){super(...args);resourceAudit.workers.add(this);}
        terminate(){resourceAudit.workers.delete(this);return super.terminate();}
      };
    })()`);
      const snapshots = [];
      for (let batch = 0; batch < 3; batch++) {
        const result = await evaluate(`(async () => {
        const $=s=>document.querySelector(s),wait=ms=>new Promise(r=>setTimeout(r,ms));
        const {state}=await import('./editor/state.js'),{layerRasterCache}=await import('./common/core/texture-features.js');
        const {Group}=await import('./model.js'),{createFunctionCurve}=await import('./animation/curves/function-curve.js');
        const until=async fn=>{for(let i=0;i<200;i++){if(fn())return;await wait(15);}throw Error('Resource lifecycle timeout: '+$('#toast').textContent);};
        const close=async()=>{
          resourceAudit.closed.push(new WeakRef(state.project));
          $('.project-tab.active [data-close-project-tab]').click();
          await until(()=>!!$('.app-prompt-dialog[open]'));
          $('.app-prompt-dialog .app-prompt-actions').children[1].click();
          await until(()=>state.projectHomeActive);
        };
        for(let i=0;i<4;i++){
          if(!state.projectHomeActive) $('#newProjectTab').click();
          $('[data-home-format="bedrock_entity"]').click();$('#newModelProjectForm').requestSubmit();
          const scene=$('#sceneCanvas');scene.focus();scene.dispatchEvent(new KeyboardEvent('keydown',{key:'c',bubbles:true}));
          $('[data-action="createTexture"]').click();$('#textureCreateType').value='solid';$('#textureCreateWidth').value=32;$('#textureCreateHeight').value=32;$('#textureCreateForm').requestSubmit();
          await until(()=>state.textureAssets.length===1&&$('#textureCanvas').width===32);
          const group=new Group({uid:crypto.randomUUID(),name:'resource_group',children:[state.project.elements[0].uid]});
          state.project.groups.push(group);state.project.outliner=[group.uid];
          const animation={uid:crypto.randomUUID(),name:'animation.resources',fps:24,length:24,loop:'loop',tracks:{[group.uid]:{
            position:[{frame:0,value:[0,0,0]},{frame:24,value:[10,2,3]}],rotation:[],scale:[],
            transitions:{position:[{from:0,to:24,type:'custom',args:[],curve:createFunctionCurve()}]}}}};
          state.project.animations.push(animation);state.activeAnimationUid=animation.uid;state.selectedUids=new Set([group.uid]);
          state.project.molangVariables=[{uid:crypto.randomUUID(),name:'resource_value',field:'variable.resource_value',value:'math.sin(q.anim_time)',description:'test'}];
          for(const mode of ['paint','animate','edit']){$('.mode-tab[data-mode="'+mode+'"]').click();await wait(35);}
          await wait(80);await close();
          if(layerRasterCache.size)throw Error('Closed project retained editable layer rasters: '+layerRasterCache.size);
          $('[data-home-format="bedrock_particle"]').click();await until(()=>state.mode==='particle');
          $('[data-particle-page="texture"]').click();
          const image=document.createElement('canvas');image.width=image.height=8;
          image.getContext('2d').fillRect(0,0,8,8);
          const png=await new Promise(r=>image.toBlob(r)),transfer=new DataTransfer();
          transfer.items.add(new File([png],'resource.png',{type:'image/png'}));
          $('#particleTextureInput').files=transfer.files;$('#particleTextureInput').dispatchEvent(new Event('change',{bubbles:true}));
          await until(()=>!!state.project.formatData.particleEditor.textureSource);
          $('#particlePlayPause').click();await wait(100);await close();
        }
        await wait(150);
        return { buffers:resourceAudit.buffers.size, textures:resourceAudit.textures.size, workers:resourceAudit.workers.size, layerRasters:layerRasterCache.size, tabs:document.querySelectorAll('.project-tab').length };
      })()`);
        await win.webContents.debugger.sendCommand('HeapProfiler.collectGarbage');
        const { usedSize } = await win.webContents.debugger.sendCommand('Runtime.getHeapUsage');
        const dom = await win.webContents.debugger.sendCommand('Memory.getDOMCounters');
        const retainedProjects = await evaluate('resourceAudit.closed.filter(ref=>ref.deref()).length');
        snapshots.push({
          ...result,
          retainedProjects,
          heapMb: +(usedSize / 1048576).toFixed(2),
          nodes: dom.nodes,
          documents: dom.documents,
          listeners: dom.jsEventListeners
        });
      }
      const [first, , last] = snapshots;
      if (
        last.workers > 2 ||
        last.buffers > first.buffers + 8 ||
        last.textures > first.textures ||
        last.retainedProjects > first.retainedProjects ||
        last.heapMb > first.heapMb + 10 ||
        last.nodes > first.nodes + 100 ||
        last.listeners > first.listeners + 20
      )
        throw Error('Resource growth: ' + JSON.stringify(snapshots));
      if (errors.length) throw Error(errors.join('\n'));
      console.log('Project resource lifecycle:', JSON.stringify(snapshots));
      clearTimeout(timeout);
      app.exit(0);
    })
    .catch((error) => {
      console.error(error);
      clearTimeout(timeout);
      app.exit(1);
    });
}
