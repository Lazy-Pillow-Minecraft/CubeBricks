const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');
const profile =
  process.env.CB_TEMPLATE_ROTATION_PROFILE ||
  require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cb-template-rotation-'));
if (
  path.dirname(path.resolve(profile)) !== path.resolve(os.tmpdir()) ||
  !path.basename(profile).startsWith('cb-template-rotation-')
)
  throw Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CB_TEMPLATE_ROTATION_PROFILE: profile };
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
    console.error('Template rotation test timed out');
    app.exit(1);
  }, 45000);
  app
    .whenReady()
    .then(async () => {
      const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true, backgroundThrottling: false } });
      await win.loadFile(path.resolve('src/index.html'));
      const result = await win.webContents.executeJavaScript(`(async()=>{
      const {Cube,CubeBricksProject}=await import('./model.js');
      const {createTextureTemplateController}=await import('./texture/uv/template-controller.js');
      const {createBlockbenchFaceUvSlots,getBlockbenchBoxUv}=await import('./common/core/geometry-utils.js');
      const {loadRaster,layerRasterCache}=await import('./common/core/texture-features.js');
      const {captureUvLayout,compareUvLayouts}=await import('./texture/uv/uv-remap-record.js');
      const {remapUvPixels}=await import('./texture/uv/uv-remap-raster.js');
      const names=['north','south','east','west','up','down'],noop=()=>{};
      const check=(value,message)=>{if(!value)throw Error(message)};
      const raster=document.createElement('canvas');raster.width=32;raster.height=48;
      const ctx=raster.getContext('2d'),pixels=ctx.createImageData(32,48);
      // One logical texel occupies 2 x 3 physical pixels. This also avoids
      // nearest-neighbour tie-breaking differences within an enlarged texel.
      for(let y=0;y<48;y++)for(let x=0;x<32;x++){const p=(y*32+x)*4,u=Math.floor(x/2),v=Math.floor(y/3);pixels.data.set([u*14,v*15,(u*13+v*17)%256,255],p)}
      ctx.putImageData(pixels,0,0);
      const options={name:'upright.png',selectedOnly:false,cleanInvalidFaces:false,powerOfTwo:false,keepMultiTexture:true,keepLayers:false,paddingEnabled:true,padding:1,multiple:4};
      function setup(cubes,keepLayers=false){
        const source={_uid:crypto.randomUUID(),id:'source',source:raster.toDataURL(),uvWidth:16,uvHeight:16};
        if(keepLayers){source.layers=[{uid:crypto.randomUUID(),source:source.source,name:'pixels',visible:true,opacity:100,blendMode:'normal'}];source.activeLayerUid=source.layers[0].uid;layerRasterCache.set(source.activeLayerUid,{canvas:raster,savedSource:source.source})}
        const project=new CubeBricksProject({formatId:'bedrock_entity',elements:cubes,outliner:cubes.map(cube=>cube.uid)}),state={project,textureAssets:[source],history:[]};
        const controls=new Map([['#textureProgressDialog',{open:false,showModal(){this.open=true},close(){this.open=false}}],['#textureGenerationProgress',{}],['#textureGenerationStatus',{}],['#textureGenerationCounter',{}]]);
        const controller=createTextureTemplateController({state,$:selector=>controls.get(selector),CUBE_FACE_NAMES:names,getSelectionExpansion:()=>({elementSet:new Set()}),isProceduralShape:()=>false,getSubdivisionSession:()=>null,subdivisionPatch:()=>null,syncSubdivisionEdits:noop,invalidateUvPreviewTextureState:noop,renderTextureList:noop,activateProjectTexture:noop,markDirty:noop,snapshot:noop,toast:noop,setCubeFaceCulled:noop,invalidateAllRenderGeometry:noop,renderAll:noop,activeSnapSubdivisions:()=>16,textureAssetForReference:reference=>reference==='#source'?source:null,loadTextureAssetImage:async()=>raster});
        return {state,source,controller};
      }
      let cases=0;
      for(const boxUv of [false,true])for(const normalized of [false,true])for(const rotation of [0,90,180,270,-90,450])for(const flips of [0,1,2,3]){
        const odd=Math.abs(rotation/90)%2===1,base=odd?[2,3,4,7]:[2,3,6,5],uv=[...base];
        if(flips&1)[uv[0],uv[2]]=[uv[2],uv[0]];if(flips&2)[uv[1],uv[3]]=[uv[3],uv[1]];
        const cube=new Cube({size:[4,2,3],uvMode:'face',autoUv:false,uvNormalized:normalized,faces:Object.fromEntries(names.map(name=>[name,{uv:[...uv],rotation,texture:'#source'}]))});
        const keepLayers=rotation===90&&flips===1,{state,source,controller}=setup([cube],keepLayers),before=captureUvLayout(state.project,state.textureAssets);
        const stored=state.project.elements[0],oldSlots=new Map(names.map(name=>[name,createBlockbenchFaceUvSlots(stored.faces[name].uv,rotation)]));
        await controller.createTextureTemplate({...options,boxUv,keepLayers});
        const asset=state.textureAssets.at(-1),image=await loadRaster(asset.source),out=image.getContext('2d').getImageData(0,0,image.width,image.height);
        for(const name of names){
          const face=stored.faces[name],dest=boxUv?getBlockbenchBoxUv(stored,name):face.uv;
          check(face.rotation===0,'rotation reset '+[boxUv,normalized,rotation,flips,name]);
          const axes=name==='up'||name==='down'?[4,3]:name==='east'||name==='west'?[3,2]:[4,2];
          const size=[Math.abs(dest[2]-dest[0]),Math.abs(dest[3]-dest[1])];
          check(size.join(',')===(boxUv||normalized?axes:[4,2]).join(','),'upright dimensions '+[boxUv,normalized,rotation,flips,name]);
          const slots=createBlockbenchFaceUvSlots(dest),old=oldSlots.get(name);
          for(let y=0;y<size[1];y++)for(let x=0;x<size[0];x++){
            if((boxUv||normalized)&&(x!==0&&x!==size[0]-1||y!==0&&y!==size[1]-1))continue;
            const u=(x+.5)/size[0],v=(y+.5)/size[1];
            const sample=(s,axis)=>s[0][axis]+(s[1][axis]-s[0][axis])*u+(s[2][axis]-s[0][axis])*v;
            const sx=Math.floor(sample(old,0)*2),sy=Math.floor(sample(old,1)*3),dx=Math.floor(sample(slots,0)),dy=Math.floor(sample(slots,1));
            const actual=out.data.slice((dy*out.width+dx)*4,(dy*out.width+dx)*4+4),expected=pixels.data.slice((sy*32+sx)*4,(sy*32+sx)*4+4);
            check(actual.join(',')===expected.join(','),'appearance preserved '+[boxUv,normalized,rotation,flips,name,x,y]+' '+JSON.stringify({actual:[...actual],expected:[...expected],dest,old,source:[sx,sy],target:[dx,dy]}));
          }
        }
        if(keepLayers){
          check(asset.layers.length===1,'layer count preserved');
          const layer=await loadRaster(asset.layers[0].source),layerPixels=layer.getContext('2d').getImageData(0,0,layer.width,layer.height).data;
          check(layerPixels.every((value,index)=>value===out.data[index]),'preserved layer is reoriented too');
        }
        if(!normalized&&!boxUv){
          const record=compareUvLayouts(before,captureUvLayout(state.project,state.textureAssets));
          const mapped={width:out.width,height:out.height,data:new Uint8ClampedArray(out.data.length)};
          remapUvPixels(record,source._uid,pixels,asset._uid,mapped);
          check(mapped.data.every((value,index)=>value===out.data[index]),'cbuv mapping matches generated atlas');
        }
        layerRasterCache.clear();cases++;
      }
      const cubes=[0,90].map(rotation=>new Cube({size:[4,2,3],uvMode:'face',autoUv:false,faces:{north:{uv:[2,3,6,5],rotation,texture:'#source'},south:null,east:null,west:null,up:null,down:null}}));
      const {state,controller}=setup(cubes);
      await controller.createTextureTemplate({...options,boxUv:false,keepMultiTexture:false});
      check(state.project.elements[0].faces.north.uv.join(',')!==state.project.elements[1].faces.north.uv.join(','),'differently rotated source artwork cannot share a slot');
      const tiled=setup([90,270].map((rotation,index)=>new Cube({size:[4,2,3],uvMode:'face',autoUv:false,faces:{north:{uv:index?[6,5,2,3]:[2,3,6,5],rotation,texture:'#source',tiling:{offsetX:4,offsetY:9,width:8,height:6}},south:null,east:null,west:null,up:null,down:null}})));
      tiled.source.mode='tiled';
      await tiled.controller.createTextureTemplate({...options,boxUv:false,keepMultiTexture:false});
      const tileImage=await loadRaster(tiled.state.textureAssets.at(-1).source),tilePixels=tileImage.getContext('2d').getImageData(0,0,tileImage.width,tileImage.height);
      const tileFaces=tiled.state.project.elements.map(cube=>cube.faces.north);
      check(tileFaces[0].uv.join(',')===tileFaces[1].uv.join(','),'identical tiled artwork can still share upright UVs');
      for(const face of tileFaces){
        check(face.rotation===0,'tiled face rotation is cleared');
        for(let y=0;y<2;y++)for(let x=0;x<4;x++){
          const from=(Math.floor(9+(y+.5)*3)*32+Math.floor(4+(x+.5)*2))*4,to=((face.uv[1]+y)*tilePixels.width+face.uv[0]+x)*4;
          check(tilePixels.data.slice(to,to+4).join(',')===pixels.data.slice(from,from+4).join(','),'tiled appearance survives clearing rotation');
        }
      }
      return {cases,sharingIsolation:true,tiled:true};
    })()`);
      console.log('Template UV rotation:', JSON.stringify(result));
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
