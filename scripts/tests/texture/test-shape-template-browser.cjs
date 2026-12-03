const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');
const profile = path.resolve(
  process.env.CB_SHAPE_TEMPLATE_PROFILE || require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cb-shape-template-'))
);
if (path.dirname(profile) !== path.resolve(os.tmpdir()) || !path.basename(profile).startsWith('cb-shape-template-'))
  throw Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CB_SHAPE_TEMPLATE_PROFILE: profile };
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
    console.error('Shape template test timed out');
    app.exit(1);
  }, 120000);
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
      const $=selector=>document.querySelector(selector),wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
      const until=async(fn,label)=>{for(let i=0;i<1500;i++){if(fn())return;await wait(20);}throw Error('Timeout: '+label+'; '+$('#toast').textContent);};
      const check=(ok,message)=>{if(!ok)throw Error(message+'; '+$('#toast').textContent);};
      await until(()=>!$('#startupCover'),'startup');
      const {state}=await import('./editor/state.js');
      const key=(key,flags={})=>{const scene=$('#sceneCanvas');scene.focus();scene.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...flags}));};
      const {Cube,Shape,CubeBricksProject}=await import('./model.js');
      const {getBlockbenchBoxUv,createBlockbenchFaceUvSlots}=await import('./common/core/geometry-utils.js');
      const {TEMPLATE_FACE_COLORS}=await import('./texture/uv/template-colors.js');
      const {WebGLSceneRenderer}=await import('./render/webgl-renderer.js');
      const {loadRaster}=await import('./common/core/texture-features.js');
      const summaries=[],captures={};
      const hex=color=>color.match(/[0-9a-f]{2}/gi).map(channel=>parseInt(channel,16)).concat(255).join(',');
      const read=async asset=>{const image=await loadRaster(asset.source),canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);return {width:canvas.width,pixels:ctx.getImageData(0,0,canvas.width,canvas.height).data};};
      const pixel=(raster,x,y)=>raster.pixels.slice((Math.floor(y)*raster.width+Math.floor(x))*4,(Math.floor(y)*raster.width+Math.floor(x))*4+4).join(',');
      const uvOf=(cube,name)=>cube.uvMode==='box'?getBlockbenchBoxUv(cube,name):cube.faces[name].uv;
      const crop=(raster,uv)=>{const output=[];for(let y=Math.min(uv[1],uv[3]);y<Math.max(uv[1],uv[3]);y++)for(let x=Math.min(uv[0],uv[2]);x<Math.max(uv[0],uv[2]);x++)output.push(pixel(raster,x,y));return output.join('|');};
      async function generate(boxUv,keepLayers,keepMulti=true){
        const previous=state.textureAssets.length;
        $('[data-action="createTexture"]').click();
        $('#textureCreateType').value='template';$('#textureCreateType').dispatchEvent(new Event('change',{bubbles:true}));
        $('#textureTemplateBoxUv').checked=boxUv;$('#textureTemplateKeepLayers').checked=keepLayers;
        $('#textureTemplateKeepMulti').checked=keepMulti;$('#textureTemplatePaddingEnabled').checked=true;$('#textureTemplatePadding').value='2';
        $('#textureCreateForm').requestSubmit();
        await until(()=>state.textureAssets.length===previous+1&&!$('#textureProgressDialog').open,'template generation');
        await wait(40);return state.textureAssets.at(-1);
      }
      for(const type of ['polygon_prism','dodecahedron','truncated_icosahedron'])for(const relief of [false,true])for(const boxUv of [false,true]){
        if(!state.projectHomeActive)$('#newProjectTab').click();
        $('[data-home-format="bedrock_entity"]').click();$('#newModelProjectForm').requestSubmit();
        $('[data-create-shape="'+type+'"]').click();await until(()=>!!$('[data-shape-prevent-z-fighting]'),'Shape controls');
        state.project.snap.subdivisions=64;
        check($('[data-shape-prevent-z-fighting]').checked,type+' correction is enabled on creation');
        if($('[data-shape-prevent-z-fighting]').checked!==relief)$('[data-shape-prevent-z-fighting]').click();
        if(relief){const input=$('[data-parameter="inwardAngle"]');input.value='30';input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));input.blur();}
        const uid=state.selectedUid;
        const ordinary=new Cube({position:[7,0,0],size:[3,3,3]});state.project.elements.push(ordinary);state.project.outliner.push(ordinary.uid);
        const asset=await generate(boxUv,!boxUv),raster=await read(asset),owner=state.project.getNode(uid);
        check(owner.preserveSubdivisionEdits&&$('[data-field="preserveSubdivisionEdits"]').checked,type+' texture assignment enables preserving subdivision UVs');
        let partial=0,full=0;
        const cubes=owner.toCubes(state.project).concat(ordinary);
        for(const cube of cubes)for(const [name,face]of Object.entries(cube.faces||{})){
          if(!face||face.texture===null)continue;
          const uv=uvOf(cube,name),left=Math.min(uv[0],uv[2]),right=Math.max(uv[0],uv[2]),top=Math.min(uv[1],uv[3]),bottom=Math.max(uv[1],uv[3]);
          if(right-left<3||bottom-top<3)continue;
          const edges=new Set();
          if(cube===ordinary||!face.templateEdges){[0,1,2,3].forEach(edge=>edges.add(edge));full++;}
          else {partial++;const slots=createBlockbenchFaceUvSlots(uv,face.rotation||0);for(const [a,b]of face.templateEdges){const p=slots[a],q=slots[b];edges.add(p[1]===q[1]?p[1]===top?0:2:p[0]===left?3:1);}}
          const samples=[[(left+right)/2,top],[right-1,(top+bottom)/2],[(left+right)/2,bottom-1],[left,(top+bottom)/2]];
          for(let edge=0;edge<4;edge++)check(pixel(raster,...samples[edge])===hex(TEMPLATE_FACE_COLORS[name][edges.has(edge)?'outline':'fill']),type+'/'+relief+'/'+boxUv+'/'+name+': edge '+edge+' has correct perimeter or interior color');
        }
        check(partial>0&&full>=6,'polygon and ordinary rectangle faces were both tested');
        const before=owner.toCubes(state.project).map(cube=>Object.entries(cube.faces).filter(([,face])=>face&&face.texture!==null).map(([name])=>[name,crop(raster,uvOf(cube,name))]));
        const repacked=await generate(boxUv,false),repackedRaster=await read(repacked);
        owner.toCubes(state.project).forEach((cube,index)=>before[index].forEach(([name,pixels])=>check(crop(repackedRaster,uvOf(cube,name))===pixels,'existing textured pixels survive repacking without new outlines')));
        const patches=JSON.stringify(owner.subdivisionEdits),uvBefore=JSON.stringify(owner.toCubes(state.project).map(cube=>Object.entries(cube.faces).filter(([,face])=>face&&face.texture!==null).map(([name])=>uvOf(cube,name))));
        const radius=$('[data-parameter="radius"]'),oldRadius=owner.parameters.radius;
        radius.value=String(oldRadius+.5);radius.dispatchEvent(new Event('input',{bubbles:true}));radius.dispatchEvent(new Event('change',{bubbles:true}));radius.blur();await wait(40);
        check(owner.parameters.radius===oldRadius+.5&&JSON.stringify(owner.subdivisionEdits)===patches,type+' parameter edits retain texture UV patches');
        if(!boxUv)check(JSON.stringify(owner.toCubes(state.project).map(cube=>Object.entries(cube.faces).filter(([,face])=>face&&face.texture!==null).map(([name])=>uvOf(cube,name))))===uvBefore,type+' per-face UVs remain unchanged after resizing the Shape');
        const saved=new CubeBricksProject(JSON.parse(state.project.serialize())).getNode(uid);
        check(saved.preserveSubdivisionEdits&&JSON.stringify(saved.subdivisionEdits)===patches,type+' preserving subdivision UVs survives saving and reopening');
        summaries.push({type,relief,boxUv,partial,full});
        if(relief&&!boxUv)captures[type+'-atlas']=asset.source.split(',')[1];
        if(type==='polygon_prism'&&relief&&!boxUv){
          for(let step=0;step<3;step++){key('z',{ctrlKey:true});await wait(80);}
          check(!state.project.getNode(uid).preserveSubdivisionEdits,'undoing the first template assignment restores the previous preservation switch');
          key('Z',{ctrlKey:true,shiftKey:true});await wait(80);
          check(state.project.getNode(uid).preserveSubdivisionEdits,'redoing texture assignment restores preservation with the UVs');
        }
      }
      // Equal source UVs may share an atlas slot only if their fallback
      // artwork also matches, including the polygon perimeter mask.
      const {shapeRegistry}=await import('./shapes/builtins.js');
      shapeRegistry.register({id:'template_edge_test',label:'Template edge test',generate:()=>[0,1,0].map(edge=>({size:[8,0,8],uvMode:'face',faces:{north:null,south:null,east:null,west:null,down:null,up:{uv:[0,0,8,8],templateEdges:edge?[[2,3]]:[[0,1]]}}}))},{external:true});
      $('#newProjectTab').click();$('[data-home-format="bedrock_entity"]').click();$('#newModelProjectForm').requestSubmit();
      const custom=new Shape({shapeType:'template_edge_test',uvMode:'face'});state.project.elements=[custom];state.project.outliner=[custom.uid];state.project.invalidateHierarchyIndex();state.selectedUid=custom.uid;state.selectedUids=new Set([custom.uid]);
      await generate(false,false,false);
      const shared=custom.toCubes(state.project).map(cube=>cube.faces.up.uv.join(','));
      check(shared[0]!==shared[1]&&shared[0]===shared[2],'UV sharing distinguishes different outlines and still reuses identical artwork');
      summaries.push({sharedOutlineIsolation:true});
      // Render exaggerated inclinations so missing central coverage would be
      // visible, independently of the pixel-template assertions above.
      const preview=new WebGLSceneRenderer(document.createElement('canvas'));
      for(const type of ['dodecahedron','truncated_icosahedron']){
        const project=new CubeBricksProject({formatId:'bedrock_entity',elements:[new Shape({shapeType:type,color:'#9061c9',parameters:{preventZFighting:true,inwardAngle:45}})]});
        const camera={mode:'edit',projection:'orthographic',yaw:.6,pitch:.5,zoom:1,target:[0,0,0],panX:0,panY:0,grid:false,wire:false,previewShade:true,renderMode:'solid',selectedUids:new Set(),captureModelOnly:true,captureWidth:512,captureHeight:512,capturePixelWidth:512,capturePixelHeight:512,cubeBirthMs:0,cubeDeathMs:0};
        preview.render(project,null,camera);preview.render(project,null,{...camera,...preview.fitCameraToVisibleModel(project,camera,1,1.25)});
        check(preview.gl.getError()===preview.gl.NO_ERROR,'large-angle Shape renders without WebGL errors');
        captures[type+'-45deg']=preview.captureImageCanvas().toDataURL('image/png').split(',')[1];
      }
      return {summaries,captures};
    })()`);
      await fs.mkdir(path.resolve('build/performance'), { recursive: true });
      for (const [name, png] of Object.entries(result.captures))
        await fs.writeFile(
          path.resolve('build/performance/shape-template-' + name + '.png'),
          Buffer.from(png, 'base64')
        );
      if (errors.length) throw Error(errors.join('\n'));
      console.log('Shape template pixels and repacking:', JSON.stringify(result.summaries));
      clearTimeout(timeout);
      app.exit(0);
    })
    .catch((error) => {
      console.error(error);
      clearTimeout(timeout);
      app.exit(1);
    });
}
