import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { prepareNativeBrowserRuntime } from './native-runtime.mjs';
import { classifyWebGpuAdapter } from './webgpu-conformance.mjs';

const PROFILES=[
  {
    id:'headless-adapter-selection',
    forcedSoftware:false,
    args:[
      '--enable-gpu',
      '--enable-unsafe-webgpu',
      '--enable-dawn-features=allow_unsafe_apis',
      '--use-gpu-in-tests',
    ],
  },
  {
    id:'swiftshader-webgpu',
    forcedSoftware:true,
    args:[
      '--enable-unsafe-webgpu',
      '--enable-unsafe-swiftshader',
      '--enable-features=Vulkan',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--use-vulkan=swiftshader',
      '--use-webgpu-adapter=swiftshader',
      '--disable-vulkan-surface',
      '--enable-dawn-features=allow_unsafe_apis',
      '--use-gpu-in-tests',
    ],
  },
];

function stable(value){
  if(Array.isArray(value)) return value.map(stable);
  if(value&&typeof value==='object'){
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a],[b])=>a.localeCompare(b))
        .map(([key,item])=>[key,stable(item)])
    );
  }
  return value;
}

function sha256(value){
  return crypto.createHash('sha256')
    .update(typeof value==='string'?value:JSON.stringify(stable(value)))
    .digest('hex');
}

export function extractOwnedShader(repoRoot){
  const file=path.join(repoRoot,'systemia','world-engine','webgpu.ts');
  const source=fs.readFileSync(file,'utf8');
  const match=source.match(/export const EVERCRAFT_WEBGPU_WGSL=\`([\s\S]*?)\`;\s*\n/);
  if(!match) throw new Error('world_engine_owned_wgsl_not_found');
  return {
    source:match[1],
    source_file:'systemia/world-engine/webgpu.ts',
    sha256:'sha256:'+sha256(match[1]),
  };
}

async function startLoopbackPage(){
  const server=http.createServer((_request,response)=>{
    response.writeHead(200,{
      'content-type':'text/html; charset=utf-8',
      'cache-control':'no-store',
    });
    response.end('<!doctype html><meta charset="utf-8"><title>Evercraft World Engine reference frame</title><body>Evercraft World Engine reference frame</body>');
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const address=server.address();
  if(!address||typeof address==='string') throw new Error('reference_frame_loopback_invalid');
  return {server,url:`http://127.0.0.1:${address.port}/`};
}

async function closeServer(server){
  if(!server?.listening) return;
  await new Promise(resolve=>server.close(resolve));
}

async function loadPlaywright(sourceDir){
  const require=createRequire(path.join(sourceDir,'package.json'));
  return require('playwright');
}

async function executeReferenceFrame(page,shaderSource){
  return page.evaluate(async({shaderSource})=>{
    const fail=(error,detail={})=>({ok:false,error,...detail});
    if(!globalThis.isSecureContext) return fail('reference_frame_secure_context_required');
    if(!navigator.gpu) return fail('reference_frame_navigator_gpu_unavailable');

    const adapter=await navigator.gpu.requestAdapter({powerPreference:'high-performance'});
    if(!adapter) return fail('reference_frame_adapter_unavailable');

    let adapterInfo={};
    try{
      const raw=adapter.info || (
        typeof adapter.requestAdapterInfo==='function'
          ? await adapter.requestAdapterInfo()
          : {}
      );
      adapterInfo={
        vendor:raw?.vendor||'',
        architecture:raw?.architecture||'',
        device:raw?.device||'',
        description:raw?.description||'',
        subgroupMinSize:raw?.subgroupMinSize,
        subgroupMaxSize:raw?.subgroupMaxSize,
      };
    }catch(error){
      adapterInfo={info_error:String(error?.message||error)};
    }

    const device=await adapter.requestDevice();
    const module=device.createShaderModule({code:shaderSource});
    const compilation=await module.getCompilationInfo();
    const shaderErrors=compilation.messages
      .filter(message=>message.type==='error')
      .map(message=>message.message);
    if(shaderErrors.length){
      device.destroy();
      return fail('reference_frame_owned_shader_compile_failed',{shaderErrors});
    }

    const frameLayout=device.createBindGroupLayout({
      entries:[
        {binding:0,visibility:GPUShaderStage.VERTEX|GPUShaderStage.FRAGMENT,buffer:{type:'uniform'}},
        {binding:1,visibility:GPUShaderStage.FRAGMENT,buffer:{type:'read-only-storage'}},
      ],
    });
    const objectLayout=device.createBindGroupLayout({
      entries:[
        {binding:0,visibility:GPUShaderStage.VERTEX|GPUShaderStage.FRAGMENT,buffer:{type:'uniform'}},
        {binding:1,visibility:GPUShaderStage.FRAGMENT,sampler:{type:'filtering'}},
        {binding:2,visibility:GPUShaderStage.FRAGMENT,texture:{sampleType:'float'}},
        {binding:3,visibility:GPUShaderStage.FRAGMENT,texture:{sampleType:'float'}},
        {binding:4,visibility:GPUShaderStage.FRAGMENT,texture:{sampleType:'float'}},
        {binding:5,visibility:GPUShaderStage.FRAGMENT,texture:{sampleType:'float'}},
      ],
    });
    const pipelineLayout=device.createPipelineLayout({
      bindGroupLayouts:[frameLayout,objectLayout],
    });
    const pipeline=device.createRenderPipeline({
      layout:pipelineLayout,
      vertex:{
        module,
        entryPoint:'vs_main',
        buffers:[{
          arrayStride:48,
          attributes:[
            {shaderLocation:0,offset:0,format:'float32x3'},
            {shaderLocation:1,offset:12,format:'float32x3'},
            {shaderLocation:2,offset:24,format:'float32x2'},
            {shaderLocation:3,offset:32,format:'float32x4'},
          ],
        }],
      },
      fragment:{
        module,
        entryPoint:'fs_main',
        targets:[{format:'rgba8unorm'}],
      },
      primitive:{topology:'triangle-list',frontFace:'ccw',cullMode:'back'},
      depthStencil:{
        format:'depth24plus',
        depthWriteEnabled:true,
        depthCompare:'less',
      },
    });

    const vertexData=new Float32Array([
      -1,-1,0, 0,0,1, 0,0, 1,0,0,1,
       3,-1,0, 0,0,1, 2,0, 1,0,0,1,
      -1, 3,0, 0,0,1, 0,2, 1,0,0,1,
    ]);
    const vertexBuffer=device.createBuffer({
      size:vertexData.byteLength,
      usage:GPUBufferUsage.VERTEX|GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(vertexBuffer,0,vertexData);

    const frameValues=new Float32Array([
      1,0,0,0,
      0,1,0,0,
      0,0,1,0,
      0,0,0,1,
      0,0,1,1,
      1,0,0,0,
    ]);
    const frameBuffer=device.createBuffer({
      size:96,
      usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(frameBuffer,0,frameValues);

    const lightValues=new Float32Array([
      0,1,0,1,
      1,1,1,1,
      0,0,0,0,
      0,0,-1,0,
    ]);
    const lightBuffer=device.createBuffer({
      size:64,
      usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(lightBuffer,0,lightValues);

    const objectValues=new Float32Array([
      1,0,0,0,
      0,1,0,0,
      0,0,1,0,
      0,0,0,1,
      1,0,0,0,
      0,1,0,0,
      0,0,1,0,
      0,0,0,1,
      1,1,1,1,
      0,0,1,-1,
      0,0,0,0,
      1,0,0,0,
    ]);
    const objectBuffer=device.createBuffer({
      size:192,
      usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(objectBuffer,0,objectValues);

    const createPixelTexture=(rgba)=>{
      const texture=device.createTexture({
        size:[1,1,1],
        format:'rgba8unorm',
        usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST,
      });
      device.queue.writeTexture(
        {texture},
        new Uint8Array(rgba),
        {bytesPerRow:4,rowsPerImage:1},
        [1,1,1],
      );
      return texture;
    };

    const baseTexture=createPixelTexture([64,128,192,255]);
    const ormTexture=createPixelTexture([255,255,0,255]);
    const emissiveTexture=createPixelTexture([0,0,0,255]);
    const normalTexture=createPixelTexture([128,128,255,255]);
    const sampler=device.createSampler({
      addressModeU:'repeat',
      addressModeV:'repeat',
      magFilter:'linear',
      minFilter:'linear',
    });

    const frameBindGroup=device.createBindGroup({
      layout:frameLayout,
      entries:[
        {binding:0,resource:{buffer:frameBuffer}},
        {binding:1,resource:{buffer:lightBuffer}},
      ],
    });
    const objectBindGroup=device.createBindGroup({
      layout:objectLayout,
      entries:[
        {binding:0,resource:{buffer:objectBuffer}},
        {binding:1,resource:sampler},
        {binding:2,resource:baseTexture.createView()},
        {binding:3,resource:ormTexture.createView()},
        {binding:4,resource:emissiveTexture.createView()},
        {binding:5,resource:normalTexture.createView()},
      ],
    });

    const width=4;
    const height=4;
    const bytesPerRow=256;
    const target=device.createTexture({
      size:[width,height,1],
      format:'rgba8unorm',
      usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_SRC,
    });
    const depth=device.createTexture({
      size:[width,height,1],
      format:'depth24plus',
      usage:GPUTextureUsage.RENDER_ATTACHMENT,
    });
    const readback=device.createBuffer({
      size:bytesPerRow*height,
      usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ,
    });

    const encoder=device.createCommandEncoder();
    const pass=encoder.beginRenderPass({
      colorAttachments:[{
        view:target.createView(),
        clearValue:{r:0,g:0,b:0,a:1},
        loadOp:'clear',
        storeOp:'store',
      }],
      depthStencilAttachment:{
        view:depth.createView(),
        depthClearValue:1,
        depthLoadOp:'clear',
        depthStoreOp:'store',
      },
    });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0,frameBindGroup);
    pass.setBindGroup(1,objectBindGroup);
    pass.setVertexBuffer(0,vertexBuffer);
    pass.draw(3,1,0,0);
    pass.end();
    encoder.copyTextureToBuffer(
      {texture:target},
      {buffer:readback,bytesPerRow,rowsPerImage:height},
      [width,height,1],
    );
    device.queue.submit([encoder.finish()]);
    await device.queue.onSubmittedWorkDone();
    await readback.mapAsync(GPUMapMode.READ);
    const pixels=new Uint8Array(readback.getMappedRange().slice(0));
    const centerOffset=(2*bytesPerRow)+(2*4);
    const observedPixel=Array.from(pixels.slice(centerOffset,centerOffset+4));
    readback.unmap();

    const expectedPixel=[64,128,192,255];
    const tolerance=2;
    const verified=observedPixel.every(
      (value,index)=>Math.abs(value-expectedPixel[index])<=tolerance
    );

    vertexBuffer.destroy();
    frameBuffer.destroy();
    lightBuffer.destroy();
    objectBuffer.destroy();
    baseTexture.destroy();
    ormTexture.destroy();
    emissiveTexture.destroy();
    normalTexture.destroy();
    target.destroy();
    depth.destroy();
    readback.destroy();
    device.destroy();

    return {
      ok:verified,
      secureContext:globalThis.isSecureContext,
      adapterInfo,
      observedPixel,
      expectedPixel,
      tolerance,
      verified,
      width,
      height,
      format:'rgba8unorm',
    };
  },{shaderSource});
}

async function runProfile(chromium,profile,url,shaderSource){
  let browser=null;
  try{
    browser=await chromium.launch({headless:true,args:profile.args});
    const context=await browser.newContext({viewport:{width:640,height:480}});
    const page=await context.newPage();
    await page.goto(url,{waitUntil:'domcontentloaded',timeout:15_000});
    const proof=await executeReferenceFrame(page,shaderSource);
    const version=browser.version();
    await context.close();
    return {ok:proof.ok===true,proof,browserVersion:version,error:null};
  }catch(error){
    return {
      ok:false,
      proof:null,
      browserVersion:browser?.version?.()||null,
      error:String(error?.message||error).slice(0,3000),
    };
  }finally{
    if(browser){
      try{await browser.close();}catch{}
    }
  }
}

export async function runWorldEngineReferenceFrameConformance({
  repoRoot=path.resolve(process.cwd(),'../../..'),
  sourceDir=process.cwd(),
  stateDir=null,
}={}){
  const root=path.resolve(repoRoot);
  const browserRoot=path.resolve(sourceDir);
  const ownedState=stateDir?null:fs.mkdtempSync(
    path.join(os.tmpdir(),'evercraft-world-reference-frame-')
  );
  const state=path.resolve(stateDir||ownedState);
  const shader=extractOwnedShader(root);
  const loopback=await startLoopbackPage();
  const attempts=[];

  try{
    const prepared=await prepareNativeBrowserRuntime({
      sourceDir:browserRoot,
      stateDir:state,
      allowInstall:true,
    });
    if(prepared.ready!==true){
      throw new Error(`reference_frame_browser_runtime_not_ready:${prepared.reason||'unknown'}`);
    }

    process.env.PLAYWRIGHT_BROWSERS_PATH=path.join(state,'browsers');
    const {chromium}=await loadPlaywright(browserRoot);

    let selected=null;
    for(const profile of PROFILES){
      const result=await runProfile(
        chromium,
        profile,
        loopback.url,
        shader.source
      );
      attempts.push({
        profile:profile.id,
        forced_software:profile.forcedSoftware,
        ok:result.ok,
        error:result.error,
        browser_version:result.browserVersion,
        proof:result.proof,
      });
      if(result.ok){
        selected={profile,result};
        break;
      }
    }

    if(!selected){
      const error=new Error('reference_frame_no_executable_webgpu_profile');
      error.attempts=attempts;
      throw error;
    }

    const classification=classifyWebGpuAdapter(
      selected.result.proof.adapterInfo,
      selected.profile
    );
    const core={
      schema:'evercraft.world-engine.reference-frame-conformance.v1',
      status:'verified',
      shader_source_file:shader.source_file,
      shader_sha256:shader.sha256,
      launch_profile:selected.profile.id,
      forced_software:selected.profile.forcedSoftware,
      browser_version:selected.result.browserVersion,
      execution_class:classification.execution_class,
      hardware_execution_claim:classification.hardware_execution_claim,
      classification_reason:classification.reason,
      adapter_info:selected.result.proof.adapterInfo,
      expected_pixel:selected.result.proof.expectedPixel,
      observed_pixel:selected.result.proof.observedPixel,
      pixel_tolerance:selected.result.proof.tolerance,
      pixel_verified:selected.result.proof.verified,
      render_size:{
        width:selected.result.proof.width,
        height:selected.result.proof.height,
      },
      format:selected.result.proof.format,
      browser_runtime:{
        mode:prepared.mode,
        chromium_version:prepared.chromium_version,
        preflight_receipt_hash:prepared.receipt_hash,
        sudo_used:prepared.sudo_used,
        system_package_manager_used:prepared.system_package_manager_used,
      },
      attempts:attempts.map(attempt=>({
        profile:attempt.profile,
        forced_software:attempt.forced_software,
        ok:attempt.ok,
        error:attempt.error,
      })),
    };

    return {...core,receipt_hash:'sha256:'+sha256(core)};
  }finally{
    await closeServer(loopback.server).catch(()=>{});
    if(ownedState) fs.rmSync(ownedState,{recursive:true,force:true});
  }
}


async function executeWorldForgePlanFrame(page,shaderSource,bundle){
  return page.evaluate(async({shaderSource,bundle})=>{
    const fail=(error,detail={})=>({ok:false,error,...detail});
    if(!globalThis.isSecureContext) return fail('world_forge_plan_secure_context_required');
    if(!navigator.gpu) return fail('world_forge_plan_navigator_gpu_unavailable');
    const plan=bundle?.renderPlan;
    if(bundle?.schema!=='evercraft.fallen.world-forge-webgpu-proof-bundle.v1'||
      plan?.schema!=='evercraft.world-engine.webgpu-plan.v1'||
      !Array.isArray(plan.draws)||plan.draws.length<1||
      !Array.isArray(bundle.geometries)||!Array.isArray(bundle.textures)){
      return fail('world_forge_plan_bundle_invalid');
    }
    if(!Number.isInteger(plan.width)||!Number.isInteger(plan.height)||
      plan.width<1||plan.height<1||plan.width>512||plan.height>512){
      return fail('world_forge_plan_render_dimensions_invalid');
    }

    const adapter=await navigator.gpu.requestAdapter({powerPreference:'high-performance'});
    if(!adapter) return fail('world_forge_plan_adapter_unavailable');
    let adapterInfo={};
    try{
      const raw=adapter.info||(
        typeof adapter.requestAdapterInfo==='function'
          ? await adapter.requestAdapterInfo()
          : {}
      );
      adapterInfo={
        vendor:raw?.vendor||'',
        architecture:raw?.architecture||'',
        device:raw?.device||'',
        description:raw?.description||'',
        subgroupMinSize:raw?.subgroupMinSize,
        subgroupMaxSize:raw?.subgroupMaxSize,
      };
    }catch(error){
      adapterInfo={info_error:String(error?.message||error)};
    }

    const device=await adapter.requestDevice();
    const shaderModule=device.createShaderModule({code:shaderSource});
    const compilation=await shaderModule.getCompilationInfo();
    const shaderErrors=compilation.messages
      .filter(message=>message.type==='error')
      .map(message=>message.message);
    if(shaderErrors.length){
      device.destroy();
      return fail('world_forge_plan_owned_shader_compile_failed',{shaderErrors});
    }

    const frameLayout=device.createBindGroupLayout({
      entries:[
        {binding:0,visibility:GPUShaderStage.VERTEX|GPUShaderStage.FRAGMENT,buffer:{type:'uniform'}},
        {binding:1,visibility:GPUShaderStage.FRAGMENT,buffer:{type:'read-only-storage'}},
      ],
    });
    const objectLayout=device.createBindGroupLayout({
      entries:[
        {binding:0,visibility:GPUShaderStage.VERTEX|GPUShaderStage.FRAGMENT,buffer:{type:'uniform'}},
        {binding:1,visibility:GPUShaderStage.FRAGMENT,sampler:{type:'filtering'}},
        {binding:2,visibility:GPUShaderStage.FRAGMENT,texture:{sampleType:'float'}},
        {binding:3,visibility:GPUShaderStage.FRAGMENT,texture:{sampleType:'float'}},
        {binding:4,visibility:GPUShaderStage.FRAGMENT,texture:{sampleType:'float'}},
        {binding:5,visibility:GPUShaderStage.FRAGMENT,texture:{sampleType:'float'}},
      ],
    });
    const pipelineLayout=device.createPipelineLayout({
      bindGroupLayouts:[frameLayout,objectLayout],
    });

    const createFloatBuffer=(values,usage)=>{
      const data=new Float32Array(values);
      const buffer=device.createBuffer({
        size:Math.max(4,data.byteLength),
        usage:usage|GPUBufferUsage.COPY_DST,
      });
      device.queue.writeBuffer(buffer,0,data);
      return buffer;
    };
    const frameValues=[
      ...plan.viewProjectionMatrix,
      ...plan.cameraPosition,
      plan.exposure,
      plan.lights.length,0,0,0,
    ];
    const lightValues=[];
    for(const light of plan.lights){
      lightValues.push(light.kind,light.intensity,light.range,light.innerCos);
      lightValues.push(light.color[0],light.color[1],light.color[2],light.outerCos);
      lightValues.push(light.position[0],light.position[1],light.position[2],0);
      lightValues.push(light.direction[0],light.direction[1],light.direction[2],0);
    }
    if(!lightValues.length) lightValues.push(...new Array(16).fill(0));
    const frameBuffer=createFloatBuffer(frameValues,GPUBufferUsage.UNIFORM);
    const lightBuffer=createFloatBuffer(lightValues,GPUBufferUsage.STORAGE);
    const frameBindGroup=device.createBindGroup({
      layout:frameLayout,
      entries:[
        {binding:0,resource:{buffer:frameBuffer}},
        {binding:1,resource:{buffer:lightBuffer}},
      ],
    });

    const geometryById=new Map(bundle.geometries.map(item=>[item.id,item]));
    const textureById=new Map(bundle.textures.map(item=>[item.id,item]));
    const gpuTextureById=new Map();
    const gpuBuffers=[frameBuffer,lightBuffer];
    const gpuTextures=[];
    const createTexture=(asset)=>{
      if(!asset||!Number.isInteger(asset.width)||asset.width<1||
        !Number.isInteger(asset.height)||asset.height<1||
        !['rgba8unorm','rgba8unorm-srgb'].includes(asset.format)||
        !Array.isArray(asset.data)||asset.data.length!==asset.width*asset.height*4){
        throw new Error('world_forge_plan_texture_asset_invalid');
      }
      const texture=device.createTexture({
        size:[asset.width,asset.height,1],
        format:asset.format,
        usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST,
      });
      device.queue.writeTexture(
        {texture},
        new Uint8Array(asset.data),
        {bytesPerRow:asset.width*4,rowsPerImage:asset.height},
        [asset.width,asset.height,1],
      );
      gpuTextures.push(texture);
      return texture;
    };
    const getTexture=(id,fallbackPixel)=>{
      if(id){
        const existing=gpuTextureById.get(id);
        if(existing) return existing;
        const asset=textureById.get(id);
        if(!asset) throw new Error('world_forge_plan_texture_reference_missing:'+id);
        const texture=createTexture(asset);
        gpuTextureById.set(id,texture);
        return texture;
      }
      const texture=createTexture({
        width:1,height:1,format:'rgba8unorm',data:fallbackPixel,
      });
      return texture;
    };

    const width=plan.width;
    const height=plan.height;
    const target=device.createTexture({
      size:[width,height,1],
      format:'rgba8unorm',
      usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_SRC,
    });
    const depth=device.createTexture({
      size:[width,height,1],
      format:'depth24plus',
      usage:GPUTextureUsage.RENDER_ATTACHMENT,
    });
    gpuTextures.push(target,depth);
    const bytesPerRow=Math.ceil(width*4/256)*256;
    const readback=device.createBuffer({
      size:bytesPerRow*height,
      usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ,
    });

    const clear=plan.clearColor;
    const encoder=device.createCommandEncoder();
    const pass=encoder.beginRenderPass({
      colorAttachments:[{
        view:target.createView(),
        clearValue:{r:clear.r,g:clear.g,b:clear.b,a:1},
        loadOp:'clear',
        storeOp:'store',
      }],
      depthStencilAttachment:{
        view:depth.createView(),
        depthClearValue:1,
        depthLoadOp:'clear',
        depthStoreOp:'store',
      },
    });

    for(const draw of plan.draws){
      const geometry=geometryById.get(draw.geometryId);
      if(!geometry) throw new Error('world_forge_plan_geometry_missing:'+draw.geometryId);
      const vertexCount=geometry.positions.length/3;
      if(vertexCount!==draw.vertexCount||geometry.normals.length!==vertexCount*3){
        throw new Error('world_forge_plan_geometry_layout_invalid:'+draw.geometryId);
      }
      const vertexData=new Float32Array(vertexCount*12);
      for(let vertex=0;vertex<vertexCount;vertex++){
        vertexData[vertex*12]=geometry.positions[vertex*3];
        vertexData[vertex*12+1]=geometry.positions[vertex*3+1];
        vertexData[vertex*12+2]=geometry.positions[vertex*3+2];
        vertexData[vertex*12+3]=geometry.normals[vertex*3];
        vertexData[vertex*12+4]=geometry.normals[vertex*3+1];
        vertexData[vertex*12+5]=geometry.normals[vertex*3+2];
        vertexData[vertex*12+6]=geometry.uvs?.[vertex*2]??0;
        vertexData[vertex*12+7]=geometry.uvs?.[vertex*2+1]??0;
        vertexData[vertex*12+8]=geometry.tangents?.[vertex*4]??1;
        vertexData[vertex*12+9]=geometry.tangents?.[vertex*4+1]??0;
        vertexData[vertex*12+10]=geometry.tangents?.[vertex*4+2]??0;
        vertexData[vertex*12+11]=geometry.tangents?.[vertex*4+3]??1;
      }
      const vertexBuffer=device.createBuffer({
        size:vertexData.byteLength,
        usage:GPUBufferUsage.VERTEX|GPUBufferUsage.COPY_DST,
      });
      device.queue.writeBuffer(vertexBuffer,0,vertexData);
      gpuBuffers.push(vertexBuffer);

      let indexBuffer=null;
      if(draw.indexCount>0){
        if(!Array.isArray(geometry.indices)||geometry.indices.length!==draw.indexCount){
          throw new Error('world_forge_plan_index_buffer_invalid:'+draw.geometryId);
        }
        const indices=new Uint32Array(geometry.indices);
        indexBuffer=device.createBuffer({
          size:indices.byteLength,
          usage:GPUBufferUsage.INDEX|GPUBufferUsage.COPY_DST,
        });
        device.queue.writeBuffer(indexBuffer,0,indices);
        gpuBuffers.push(indexBuffer);
      }

      const objectValues=[
        ...draw.modelMatrix,
        ...draw.normalMatrix,
        ...draw.baseColor,
        draw.materialModel,draw.metallic,draw.roughness,draw.alphaCutoff,
        draw.emissive[0],draw.emissive[1],draw.emissive[2],draw.emissiveIntensity,
        ...draw.textureFlags,
      ];
      const objectBuffer=createFloatBuffer(objectValues,GPUBufferUsage.UNIFORM);
      const sampler=device.createSampler({
        addressModeU:draw.sampler.addressModeU,
        addressModeV:draw.sampler.addressModeV,
        magFilter:draw.sampler.magFilter,
        minFilter:draw.sampler.minFilter,
      });
      const baseTexture=getTexture(draw.textureRefs.baseColor,[255,255,255,255]);
      const ormTexture=getTexture(draw.textureRefs.orm,[255,255,255,255]);
      const emissiveTexture=getTexture(draw.textureRefs.emissive,[255,255,255,255]);
      const normalTexture=getTexture(draw.textureRefs.normal,[128,128,255,255]);
      const objectBindGroup=device.createBindGroup({
        layout:objectLayout,
        entries:[
          {binding:0,resource:{buffer:objectBuffer}},
          {binding:1,resource:sampler},
          {binding:2,resource:baseTexture.createView()},
          {binding:3,resource:ormTexture.createView()},
          {binding:4,resource:emissiveTexture.createView()},
          {binding:5,resource:normalTexture.createView()},
        ],
      });
      gpuBuffers.push(objectBuffer);

      const colorTarget={format:'rgba8unorm'};
      if(draw.alphaMode==='blend'){
        colorTarget.blend={
          color:{srcFactor:'src-alpha',dstFactor:'one-minus-src-alpha',operation:'add'},
          alpha:{srcFactor:'one',dstFactor:'one-minus-src-alpha',operation:'add'},
        };
      }
      const pipeline=device.createRenderPipeline({
        layout:pipelineLayout,
        vertex:{
          module:shaderModule,
          entryPoint:'vs_main',
          buffers:[{
            arrayStride:48,
            attributes:[
              {shaderLocation:0,offset:0,format:'float32x3'},
              {shaderLocation:1,offset:12,format:'float32x3'},
              {shaderLocation:2,offset:24,format:'float32x2'},
              {shaderLocation:3,offset:32,format:'float32x4'},
            ],
          }],
        },
        fragment:{
          module:shaderModule,
          entryPoint:'fs_main',
          targets:[colorTarget],
        },
        primitive:{
          topology:'triangle-list',
          frontFace:'ccw',
          cullMode:draw.doubleSided?'none':'back',
        },
        depthStencil:{
          format:'depth24plus',
          depthWriteEnabled:draw.alphaMode!=='blend',
          depthCompare:'less',
        },
      });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0,frameBindGroup);
      pass.setBindGroup(1,objectBindGroup);
      pass.setVertexBuffer(0,vertexBuffer);
      if(indexBuffer){
        pass.setIndexBuffer(indexBuffer,'uint32');
        pass.drawIndexed(draw.indexCount,1,0,0,0);
      }else{
        pass.draw(draw.vertexCount,1,0,0);
      }
    }
    pass.end();
    encoder.copyTextureToBuffer(
      {texture:target},
      {buffer:readback,bytesPerRow,rowsPerImage:height},
      [width,height,1],
    );
    device.queue.submit([encoder.finish()]);
    await device.queue.onSubmittedWorkDone();
    await readback.mapAsync(GPUMapMode.READ);
    const pixels=new Uint8Array(readback.getMappedRange().slice(0));
    const clearPixel=[clear.r,clear.g,clear.b].map(value=>Math.round(value*255));
    let coveredPixelCount=0;
    const coveredSums=[0,0,0,0];
    for(let y=0;y<height;y++){
      for(let x=0;x<width;x++){
        const offset=y*bytesPerRow+x*4;
        if(Math.max(
          Math.abs(pixels[offset]-clearPixel[0]),
          Math.abs(pixels[offset+1]-clearPixel[1]),
          Math.abs(pixels[offset+2]-clearPixel[2])
        )>6){
          coveredPixelCount++;
          for(let channel=0;channel<4;channel++) coveredSums[channel]+=pixels[offset+channel];
        }
      }
    }
    const centerOffset=Math.floor(height/2)*bytesPerRow+Math.floor(width/2)*4;
    const centerPixel=Array.from(pixels.slice(centerOffset,centerOffset+4));
    const observedPixel=coveredPixelCount
      ? coveredSums.map(value=>Math.round(value/coveredPixelCount))
      : centerPixel;
    readback.unmap();
    const centerDifference=Math.max(
      Math.abs(centerPixel[0]-clearPixel[0]),
      Math.abs(centerPixel[1]-clearPixel[1]),
      Math.abs(centerPixel[2]-clearPixel[2]),
    );
    const sampleDifference=Math.max(
      Math.abs(observedPixel[0]-clearPixel[0]),
      Math.abs(observedPixel[1]-clearPixel[1]),
      Math.abs(observedPixel[2]-clearPixel[2]),
    );
    const textureDominant=observedPixel[1]>observedPixel[0]+3&&
      observedPixel[1]>observedPixel[2]+3;
    const pixelVerified=coveredPixelCount>0&&sampleDifference>6;
    const textureSamplingVerified=textureDominant&&
      plan.draws.some(draw=>Boolean(draw.textureRefs.baseColor)&&draw.textureFlags[0]===1);

    for(const buffer of gpuBuffers){
      try{buffer.destroy();}catch{}
    }
    for(const texture of gpuTextures){
      try{texture.destroy();}catch{}
    }
    device.destroy();

    return {
      ok:pixelVerified&&textureSamplingVerified,
      secureContext:globalThis.isSecureContext,
      adapterInfo,
      renderPlanDigest:plan.digest,
      drawCount:plan.draws.length,
      geometryCount:bundle.geometries.length,
      textureCount:bundle.textures.length,
      requiredTextureIds:plan.requiredTextureIds,
      observedPixel,
      clearPixel,
      centerDifference,
      centerPixel,
      sampleDifference,
      coveredPixelCount,
      textureSamplingVerified,
      pixelVerified,
      width,
      height,
      format:'rgba8unorm',
    };
  },{shaderSource,bundle});
}

async function runWorldForgePlanProfile(chromium,profile,url,shaderSource,bundle){
  let browser=null;
  try{
    browser=await chromium.launch({headless:true,args:profile.args});
    const context=await browser.newContext({viewport:{width:640,height:480}});
    const page=await context.newPage();
    await page.goto(url,{waitUntil:'domcontentloaded',timeout:15_000});
    const proof=await executeWorldForgePlanFrame(page,shaderSource,bundle);
    const version=browser.version();
    await context.close();
    return {ok:proof.ok===true,proof,browserVersion:version,error:null};
  }catch(error){
    return {
      ok:false,
      proof:null,
      browserVersion:browser?.version?.()||null,
      error:String(error?.message||error).slice(0,3000),
    };
  }finally{
    if(browser){
      try{await browser.close();}catch{}
    }
  }
}

export async function runWorldForgeWebGpuPlanConformance({
  repoRoot=path.resolve(process.cwd(),'../../..'),
  sourceDir=process.cwd(),
  stateDir=null,
  bundlePath,
}={}){
  if(typeof bundlePath!=='string'||!bundlePath.trim()){
    throw new Error('world_forge_webgpu_bundle_path_required');
  }
  const bundle=JSON.parse(fs.readFileSync(path.resolve(bundlePath),'utf8'));
  if(bundle?.schema!=='evercraft.fallen.world-forge-webgpu-proof-bundle.v1'){
    throw new Error('world_forge_webgpu_bundle_schema_invalid');
  }
  const root=path.resolve(repoRoot);
  const browserRoot=path.resolve(sourceDir);
  const ownedState=stateDir?null:fs.mkdtempSync(
    path.join(os.tmpdir(),'evercraft-world-forge-webgpu-')
  );
  const state=path.resolve(stateDir||ownedState);
  const shader=extractOwnedShader(root);
  const loopback=await startLoopbackPage();
  const attempts=[];

  try{
    const prepared=await prepareNativeBrowserRuntime({
      sourceDir:browserRoot,
      stateDir:state,
      allowInstall:true,
    });
    if(prepared.ready!==true){
      throw new Error(`world_forge_webgpu_browser_runtime_not_ready:${prepared.reason||'unknown'}`);
    }
    process.env.PLAYWRIGHT_BROWSERS_PATH=path.join(state,'browsers');
    const {chromium}=await loadPlaywright(browserRoot);
    let selected=null;
    for(const profile of PROFILES){
      const result=await runWorldForgePlanProfile(
        chromium,profile,loopback.url,shader.source,bundle
      );
      attempts.push({
        profile:profile.id,
        forced_software:profile.forcedSoftware,
        ok:result.ok,
        error:result.error,
        browser_version:result.browserVersion,
        proof:result.proof,
      });
      if(result.ok){
        selected={profile,result};
        break;
      }
    }
    if(!selected){
      const error=new Error('world_forge_webgpu_no_executable_pixel_proof_profile');
      error.attempts=attempts;
      throw error;
    }
    const classification=classifyWebGpuAdapter(
      selected.result.proof.adapterInfo,
      selected.profile
    );
    const core={
      schema:'evercraft.fallen.world-forge-webgpu-pixel-conformance.v1',
      status:'verified',
      project_digest:bundle.compileReceipt?.projectDigest??null,
      import_source_digest:bundle.importReceipt?.sourceDigest??null,
      import_source_ref:bundle.importReceipt?.sourceRef??null,
      render_plan_digest:bundle.renderPlan.digest,
      shader_source_file:shader.source_file,
      shader_sha256:shader.sha256,
      launch_profile:selected.profile.id,
      forced_software:selected.profile.forcedSoftware,
      browser_version:selected.result.browserVersion,
      execution_class:classification.execution_class,
      hardware_execution_claim:classification.hardware_execution_claim,
      classification_reason:classification.reason,
      adapter_info:selected.result.proof.adapterInfo,
      draw_count:selected.result.proof.drawCount,
      geometry_count:selected.result.proof.geometryCount,
      texture_count:selected.result.proof.textureCount,
      required_texture_ids:selected.result.proof.requiredTextureIds,
      observed_pixel:selected.result.proof.observedPixel,
      clear_pixel:selected.result.proof.clearPixel,
      center_difference:selected.result.proof.centerDifference,
      center_pixel:selected.result.proof.centerPixel,
      sample_difference:selected.result.proof.sampleDifference,
      covered_pixel_count:selected.result.proof.coveredPixelCount,
      pixel_verified:selected.result.proof.pixelVerified,
      texture_sampling_verified:selected.result.proof.textureSamplingVerified,
      render_size:{
        width:selected.result.proof.width,
        height:selected.result.proof.height,
      },
      format:selected.result.proof.format,
      browser_runtime:{
        mode:prepared.mode,
        chromium_version:prepared.chromium_version,
        preflight_receipt_hash:prepared.receipt_hash,
        sudo_used:prepared.sudo_used,
        system_package_manager_used:prepared.system_package_manager_used,
      },
      attempts:attempts.map(attempt=>({
        profile:attempt.profile,
        forced_software:attempt.forced_software,
        ok:attempt.ok,
        error:attempt.error,
      })),
    };
    return {...core,receipt_hash:'sha256:'+sha256(core)};
  }finally{
    await closeServer(loopback.server).catch(()=>{});
    if(ownedState) fs.rmSync(ownedState,{recursive:true,force:true});
  }
}
