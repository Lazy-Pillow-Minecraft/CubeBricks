const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');
const directory = path.resolve(
  process.env.CUBEBRICKS_SEAM_TEST_PROFILE ||
    require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cubebricks-seams-'))
);
if (path.dirname(directory) !== path.resolve(os.tmpdir()) || !path.basename(directory).startsWith('cubebricks-seams-'))
  throw Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CUBEBRICKS_SEAM_TEST_PROFILE: directory };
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
    console.error('Face seam test timed out');
    app.exit(1);
  }, 60000);
  app
    .whenReady()
    .then(async () => {
      const win = new BrowserWindow({
        show: false,
        width: 800,
        height: 700,
        webPreferences: { offscreen: true, backgroundThrottling: false }
      });
      await win.loadFile(path.resolve('src/index.html'));
      const result = await win.webContents.executeJavaScript(`(async()=>{
      const { Cube, Group, CubeBricksProject, addModifier } = await import('./model.js');
      const { tiledFaceRegions, tiledFaceReference } = await import('./common/core/texture-features.js');
      const { WebGLSceneRenderer } = await import('./render/webgl-renderer.js');
      const { state } = await import('./editor/state.js');
      const canvas = document.createElement('canvas'); canvas.style.cssText = 'position:fixed;left:0;top:0;width:512px;height:512px'; document.body.append(canvas);
      const renderer = new WebGLSceneRenderer(canvas), gl = renderer.gl, checks = [], images = {};
      const texture = document.createElement('canvas'); texture.width = texture.height = 32;
      const context = texture.getContext('2d'); context.fillStyle = '#ff0000'; context.fillRect(0,0,32,32); context.fillStyle = '#ffffff'; context.fillRect(8,8,16,16);
      renderer.setTexture(texture);
      const camera = { ...state, mode:'edit', target:[0,4,0], yaw:.6, pitch:.4, zoom:1.8, panX:0, panY:0, projection:'perspective',
        renderMode:'textured', previewShade:false, grid:false, wire:false, playerReference:false, selectedUids:new Set(), cubeBirthMs:0 };
      const create = (split, type, uv=[8,8,24,24], rotation=0) => new CubeBricksProject({formatId:'bedrock_entity', renderType:type, textureSize:[32,32],
        elements:(split?[[-8,8],[0,8]]:[[-8,16]]).map(([x,w],i)=>new Cube({uid:'box'+i, position:[x,0,-4], size:[w,8,8], color:'#ffffff', shade:true, uvMode:'face',
          faces:Object.fromEntries(['north','south','east','west','up','down'].map(name=>[name,{texture:0, uv, rotation}]))})), groups:[], outliner:split?['box0','box1']:['box0']});
      const read = () => { const pixels = new Uint8Array(canvas.width*canvas.height*4); gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,pixels); return pixels; };
      const wrongColor = pixels => { let wrong=0; for(let i=0;i<pixels.length;i+=4) if(pixels[i+3]>253&&pixels[i+1]<250)wrong++; return wrong; };
      const flatDifferences = (reference,actual) => {
        let wrong=0, tested=0; const w=canvas.width,h=canvas.height;
        for(let y=2;y<h-2;y++)for(let x=2;x<w-2;x++) {
          const i=(y*w+x)*4;if(reference[i+3]!==255)continue;
          let flat=true;
          for(const [dx,dy] of [[-2,0],[2,0],[0,-2],[0,2]])for(let c=0;c<4;c++) if(Math.abs(reference[i+c]-reference[((y+dy)*w+x+dx)*4+c])>2)flat=false;
          if(!flat)continue;tested++;
          if([0,1,2,3].some(c=>Math.abs(reference[i+c]-actual[i+c])>3))wrong++;
        }
        return { wrong, tested };
      };
      // The same shader with the guard disabled must reproduce the leak.
      const uniform = gl.uniform1i.bind(gl); let guard=true;
      gl.uniform1i=(location,value)=>uniform(location,location===renderer.clampFaceUvLocation&&!guard?0:value);
      const sample=create(true,'cutout');guard=false;renderer.lastUniformClampFaceUv=undefined;renderer.render(sample,null,camera);const baseline=wrongColor(read());
      if(baseline<10)throw Error('The regression fixture did not reproduce UV bleeding');
      guard=true;
      for(const type of ['solid','cutout','translucent','solid_smooth','cutout_smooth','translucent_smooth'])for(const split of [false,true]) {
        renderer.lastUniformClampFaceUv=undefined;renderer.render(create(split,type),null,camera);const wrong=wrongColor(read());
        checks.push({label:type+'/'+split,ok:wrong===0,wrong});
        if(type==='cutout'&&split)images.textured=canvas.toDataURL();
      }
      for(const [uv,rotation] of [[[24,24,8,8],0],[[8,8,24,24],90],[[8,8,24,24],270],[[8.75,8.25,8.9,8.9],0],[[8.5,8.5,8.5,8.5],0]]) {
        renderer.render(create(true,'cutout',uv,rotation),null,camera); const wrong=wrongColor(read());checks.push({label:'uv/'+uv+'/'+rotation,ok:wrong===0,wrong});
      }
      const atlas=document.createElement('canvas');atlas.width=atlas.height=64;const ac=atlas.getContext('2d');
      ac.fillStyle='#ff0000';ac.fillRect(0,0,64,64);ac.fillStyle='#ffffff';ac.fillRect(16,16,16,16);
      const atlasEntry={uid:'texture',references:[0],mode:'default',x:8,y:8,width:32,height:32,uvWidth:32,uvHeight:32};
      renderer.setTextureAtlas(atlas,[atlasEntry]);renderer.render(create(true,'cutout'),null,camera);
      checks.push({label:'atlas-subregion',ok:wrongColor(read())===0});
      const tiled=create(true,'cutout'),parent={...atlasEntry,mode:'tiled'};
      for(const cube of tiled.elements)for(const face of Object.values(cube.faces))face.tiling={offsetX:0,offsetY:0,width:16,height:16};
      const tiles=tiled.elements.flatMap(cube=>Object.keys(cube.faces).flatMap(name=>tiledFaceRegions(cube,name).map(region=>({
        uid:cube.uid+name,references:[tiledFaceReference(cube,name,parent,region)],x:16,y:16,width:16,height:16,uvWidth:16,uvHeight:16
      }))));
      renderer.setTextureAtlas(atlas,[parent,...tiles]);renderer.render(tiled,null,camera);
      checks.push({label:'tiled-derived-faces',ok:wrongColor(read())===0});
      renderer.setTexture(texture);
      const mirror=create(false,'cutout');mirror.elements[0].position=[0,0,-4];mirror.elements[0].size=[8,8,8];
      addModifier(mirror.elements[0],'symmetry',{mode:'axes',axes:{x:true,y:false,z:false},anchor:{position:[0,0,0],rotation:[0,0,0]}},mirror);
      renderer.render(mirror,null,camera);checks.push({label:'mirrored-instances',ok:wrongColor(read())===0&&renderer.mirrorCache.instances.length>0});
      for(const projection of ['perspective','orthographic'])for(const type of ['solid','solid_smooth']) {
        const options={...camera,projection,renderMode:'normal'};
        renderer.render(create(false,type),null,options);const reference=read();
        renderer.render(create(true,type),null,options);const stats=flatDifferences(reference,read());
        checks.push({label:'normal/'+projection+'/'+type,ok:stats.wrong===0&&stats.tested>1000,...stats});
        if(projection==='perspective'&&type==='solid')images.normal=canvas.toDataURL();
      }
      renderer.render(create(false,'solid'),null,{...camera,renderMode:'normal'});const normalReference=read();
      const animated=create(true,'translucent');const group=new Group({uid:'g',children:animated.elements.map(c=>c.uid)});animated.groups.push(group);animated.outliner=[group.uid];animated.invalidateHierarchyIndex();
      renderer.render(animated,null,camera);
      for(let i=0;i<150&&!renderer.animationMeshes?.ready(animated,renderer.staticCache);i++)await new Promise(r=>setTimeout(r,10));
      if(!renderer.animationMeshes?.ready(animated,renderer.staticCache))throw Error('Animation mesh was not prepared');
      for(const renderMode of ['textured','normal']) {
        renderer.render(animated,null,{...camera,mode:'animate',renderMode});const pixels=read();
        checks.push({label:'animation/'+renderMode,ok:renderMode==='textured'?wrongColor(pixels)===0:flatDifferences(normalReference,pixels).wrong===0});
      }
      // Repainting texels may update the atlas, but a camera-only frame never
      // rebuilds/upload meshes or the UV guard rectangles.
      renderer.render(animated,null,camera);let uploads=0;
      const data=gl.bufferData.bind(gl),sub=gl.bufferSubData.bind(gl);
      gl.bufferData=(...args)=>{uploads++;return data(...args)};gl.bufferSubData=(...args)=>{uploads++;return sub(...args)};
      for(let i=0;i<8;i++)renderer.render(animated,null,{...camera,yaw:camera.yaw+i*.001});
      checks.push({label:'cached-camera-frames',ok:uploads===0,uploads});
      if(gl.getError()!==gl.NO_ERROR)throw Error('WebGL error');
      return {baseline,checks,images};
    })()`);
      const output = path.resolve('build/face-seams');
      await fs.mkdir(output, { recursive: true });
      for (const [name, source] of Object.entries(result.images))
        await fs.writeFile(path.join(output, `${name}.png`), Buffer.from(source.split(',')[1], 'base64'));
      delete result.images;
      await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(result, null, 2));
      console.log(JSON.stringify(result));
      clearTimeout(timer);
      app.exit(result.checks.every((check) => check.ok) ? 0 : 1);
    })
    .catch((error) => {
      console.error(error);
      clearTimeout(timer);
      app.exit(1);
    });
}
