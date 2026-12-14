import assert from 'node:assert/strict';
import test from 'node:test';
import {
  localWorldForgeMatrix,
  transformWorldForgePoint,
  worldForgeWorldPosition,
  worldWorldForgeMatrix
} from './world-forge-transform.js';
import { identityWorldForgeTransform, type WorldForgeNode } from './world-forge.js';

function node(id:string,transform=identityWorldForgeTransform(),parentId?:string):WorldForgeNode{
  return {id,name:id,kind:'empty',transform,...(parentId?{parentId}:{})};
}

test('quaternion local transform rotates vectors without Euler conversion',()=>{
  const transform=identityWorldForgeTransform();
  transform.rotationQuaternion={x:0,y:0,z:Math.SQRT1_2,w:Math.SQRT1_2};
  const matrix=localWorldForgeMatrix(transform);
  const x=matrix[0],y=matrix[1];
  assert.ok(Math.abs(x)<1e-6);
  assert.ok(Math.abs(y-1)<1e-6);
});

test('parent transforms compose before child transforms',()=>{
  const parentTransform=identityWorldForgeTransform();
  parentTransform.position={x:1,y:2,z:3};
  const childTransform=identityWorldForgeTransform();
  childTransform.rotationQuaternion={x:0,y:0,z:Math.SQRT1_2,w:Math.SQRT1_2};
  const nodes=[
    node('parent',parentTransform),
    node('child',childTransform,'parent')
  ];
  const world=worldWorldForgeMatrix(nodes,'child');
  assert.ok(Math.abs(world[12]-1)<1e-6);
  assert.ok(Math.abs(world[13]-2)<1e-6);
  assert.ok(Math.abs(world[14]-3)<1e-6);
  assert.deepEqual(worldForgeWorldPosition(nodes,'child'),{x:1,y:2,z:3});
  const point=transformWorldForgePoint(nodes,'child',{x:1,y:0,z:0});
  assert.ok(Math.abs(point.x-1)<1e-6);
  assert.ok(Math.abs(point.y-3)<1e-6);
  assert.ok(Math.abs(point.z-3)<1e-6);
});

test('parent-aware transform runtime fails closed on hierarchy cycles',()=>{
  const nodes=[
    node('a',identityWorldForgeTransform(),'b'),
    node('b',identityWorldForgeTransform(),'a')
  ];
  assert.throws(()=>worldWorldForgeMatrix(nodes,'a'),/world_forge_hierarchy_cycle/);
});
