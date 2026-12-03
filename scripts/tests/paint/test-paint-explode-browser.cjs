const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');
const directory = path.resolve(
  process.env.CUBEBRICKS_EXPLODE_TEST_PROFILE ||
    require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cubebricks-explode-'))
);
if (
  path.dirname(directory) !== path.resolve(os.tmpdir()) ||
  !path.basename(directory).startsWith('cubebricks-explode-')
)
  throw Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CUBEBRICKS_EXPLODE_TEST_PROFILE: directory };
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
    await fs.rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    process.exitCode = code ?? 1;
  });
} else {
  const { app, BrowserWindow } = require('electron');
  app.setPath('userData', directory);
  app.setPath('sessionData', directory);
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch('enable-unsafe-swiftshader');
  const timeout = setTimeout(() => {
    console.error('Paint explode test timed out');
    app.exit(1);
  }, 45000);
  app
    .whenReady()
    .then(async () => {
      const win = new BrowserWindow({
        show: false,
        width: 1280,
        height: 900,
        webPreferences: { offscreen: true, backgroundThrottling: false }
      });
      await win.loadFile(path.resolve('src/index.html'));
      const result = await win.webContents.executeJavaScript(`(async()=>{
      const {Cube,Group,CubeBricksProject}=await import('./model.js');
      const {WebGLSceneRenderer}=await import('./render/webgl-renderer.js');
      const {state}=await import('./editor/state.js');
      const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
      while(document.querySelector('#startupCover'))await wait(20);
      const checks=[],check=(label,ok,details={})=>{checks.push({label,ok,...details});if(!ok)throw Error(label+': '+JSON.stringify(details));};
      const canvas=document.createElement('canvas');canvas.style.cssText='position:fixed;left:0;top:0;width:512px;height:512px';document.body.append(canvas);
      const renderer=new WebGLSceneRenderer(canvas),gl=renderer.gl;
      const texture=document.createElement('canvas');texture.width=texture.height=16;
      const context=texture.getContext('2d');context.fillStyle='#9061c9';context.fillRect(0,0,16,16);renderer.setTexture(texture);
      const project=new CubeBricksProject({formatId:'bedrock_entity',textureSize:[16,16],renderType:'cutout',elements:[-4,0].map((x,i)=>new Cube({
        uid:'cube'+i,position:[x,0,-3],size:[6,6,6],uvMode:'face',
        faces:Object.fromEntries(['north','south','east','west','up','down'].map(name=>[name,{texture:0,uv:[0,0,16,16]}]))
      })),groups:[0,1].map(i=>new Group({uid:'group'+i,children:['cube'+i]})),outliner:['group0','group1']});
      const modelState=()=>{const data=JSON.parse(project.serialize());delete data.meta.modifiedAt;return JSON.stringify(data)};
      const original=modelState();
      const camera={...state,mode:'paint',target:[1,3,0],yaw:.22,pitch:.2,zoom:2,panX:0,panY:0,projection:'orthographic',
        renderMode:'textured',previewShade:false,grid:false,wire:false,playerReference:false,selectedUids:new Set(),cubeBirthMs:0,
        paintExplode:true,paintExplodeGap:3,paintPixelGrid:false,modifierResultGhost:false};
      const read=()=>{const pixels=new Uint8Array(canvas.width*canvas.height*4);gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);return pixels};
      const compare=(before,after)=>{let differing=0,covered=0;for(let i=3;i<before.length;i+=4){if(before[i]>4)covered++;if(Math.abs(before[i]-after[i])>2)differing++;}return {differing,covered}};
      const images={};
      for(const smooth of [false,true])for(const gap of [3,7])for(const exploded of [false,true]){
        camera.paintExplode=exploded;camera.paintExplodeGap=gap;
        project.renderType=smooth?'cutout_smooth':'cutout';renderer.render(project,null,camera);const expected=read();
        if(!smooth&&gap===3&&exploded)images.opaque=canvas.toDataURL();
        project.renderType=smooth?'translucent_smooth':'translucent';renderer.render(project,null,camera);const actual=read();
        const difference=compare(expected,actual);
        check('transparent-layout/'+smooth+'/'+gap+'/'+exploded,difference.covered>1000&&difference.differing<8,difference);
        if(!smooth&&gap===3&&exploded)images.translucent=canvas.toDataURL();
      }
      camera.paintExplode=true;camera.paintExplodeGap=3;project.renderType='translucent';renderer.render(project,null,camera);
      check('face-batches-match-merged-mesh',renderer.staticCache.faces.flatMap(face=>face.vertices).every((value,index)=>value===renderer.staticCache.triangles[index]));
      context.clearRect(0,0,16,16);context.fillStyle='rgba(144,97,201,.5)';context.fillRect(0,0,16,16);renderer.setTexture(texture);renderer.render(project,null,camera);
      const pixels=read(),centers=project.elements.map(cube=>{
        const move=renderer.paintExplodeOffsets.get(cube.uid)||[0,0,0];
        return renderer.projectPoint(cube.position.map((value,axis)=>value+cube.size[axis]/2+move[axis]));
      });
      for(const [index,point] of centers.entries()){
        const x=Math.round(point.x),y=canvas.height-1-Math.round(point.y),alpha=pixels[(y*canvas.width+x)*4+3];
        check('real-transparency-at-exploded-cube/'+index,alpha>50&&alpha<250,{alpha});
        const hit=renderer.pickDetailed(project,point.x,point.y,true);
        check('picking-follows-exploded-mesh/'+index,hit?.uid===project.elements[index].uid);
      }
      images.halfAlpha=canvas.toDataURL();
      let vertexUploads=0;const upload=gl.bufferData.bind(gl);
      gl.bufferData=(target,...args)=>{if(target===gl.ARRAY_BUFFER)vertexUploads++;return upload(target,...args)};
      for(let i=0;i<6;i++)renderer.render(project,null,{...camera,yaw:camera.yaw+i*.001});
      check('camera-movement-keeps-cached-vertices',vertexUploads===0,{vertexUploads});
      project.renderType='cutout';check('project-geometry-unchanged',modelState()===original);
      check('no-webgl-errors',gl.getError()===gl.NO_ERROR);
      return {checks,images};
    })()`);
      const output = path.resolve('build/paint-explode');
      await fs.mkdir(output, { recursive: true });
      for (const [name, source] of Object.entries(result.images))
        await fs.writeFile(path.join(output, name + '.png'), Buffer.from(source.split(',')[1], 'base64'));
      delete result.images;
      await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(result, null, 2));
      console.log(JSON.stringify(result));
      clearTimeout(timeout);
      app.exit(0);
    })
    .catch((error) => {
      console.error(error);
      clearTimeout(timeout);
      app.exit(1);
    });
}
