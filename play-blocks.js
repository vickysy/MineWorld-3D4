const ICE_ID=253,SLIME_ID=254,STICKY_PISTON_ID=255;
const PLAY_BLOCK_ITEMS={253:'Ice',254:'Slime Block',255:'Sticky Piston'};
function isPistonType(id){return id===PISTON_ID||id===STICKY_PISTON_ID;}
function isTranslucentPlayBlock(id){return id===ICE_ID||id===SLIME_ID;}
function initPlayBlocks(){
    const ice=pixelPattern('frosted-ice',['#a4ccde','#b0d5e3','#badbe8','#9fc6d8'],r=>{
        for(const [x,y] of [[2,3],[8,7],[4,12]]){r(x,y,4,1,'#d1e8ed');r(x+3,y-2,1,2,'#c5e3ec');}
    });
    const slime=pixelPattern('slime-gel',['#79b95d','#83c667','#8ccc6e'],r=>{
        r(2,2,12,1,'#addc94');r(2,2,1,12,'#addc94');r(3,13,11,1,'#5f9e48');r(13,3,1,10,'#5f9e48');
    });
    materials[ICE_ID]=new THREE.MeshLambertMaterial({map:ice,transparent:true,opacity:.72,depthWrite:false});
    materials[SLIME_ID]=new THREE.MeshLambertMaterial({map:slime,transparent:true,opacity:.82,depthWrite:false});
    materials[STICKY_PISTON_ID]=materials[PISTON_ID];
    Object.assign(NATURE_ITEMS,PLAY_BLOCK_ITEMS);
    Object.assign(COMMAND_ITEMS,{'冰':ICE_ID,'冰块':ICE_ID,'史莱姆':SLIME_ID,'史莱姆方块':SLIME_ID,'粘液块':SLIME_ID,'粘液活塞':STICKY_PISTON_ID,'黏性活塞':STICKY_PISTON_ID});
    recipes.push({ing:{154:2,65:1},out:ICE_ID,count:4},{ing:{5:4,65:1},out:SLIME_ID,count:2},{ing:{[PISTON_ID]:1,[SLIME_ID]:1},out:STICKY_PISTON_ID,count:1});
    const preview=new THREE.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true});preview.setSize(96,96);
    const stage=new THREE.Scene(),view=new THREE.PerspectiveCamera(38,1,.01,10);view.position.set(2,1.6,3);view.lookAt(0,0,.1);
    stage.add(new THREE.AmbientLight(0xffffff,.8));const light=new THREE.DirectionalLight(0xffffff,.8);light.position.set(2,4,5);stage.add(light);
    for(const [text,name] of Object.entries(PLAY_BLOCK_ITEMS)){
        const id=Number(text),slot=document.createElement('button');slot.className='slot nature-slot';slot.id=`inv-${id-12}`;
        slot.onclick=()=>selectSlot(id-12);slot.textContent=name;
        const model=id===STICKY_PISTON_ID?miniatureModel({id,data:{}}):new THREE.Mesh(new THREE.BoxGeometry(1,1,1),materials[id].clone());
        if(id===STICKY_PISTON_ID){model.userData.plate.position.z=.72;model.userData.rod.scale.z=.3;}
        stage.add(model);preview.render(stage,view);
        const img=document.createElement('img');img.alt='';img.src=preview.domElement.toDataURL();slot.prepend(img);stage.remove(model);disposeModModel(model);
        document.getElementById(id===STICKY_PISTON_ID?'tab-redstone':'tab-build').append(slot);
    }
    preview.dispose();
}
function playerStandingBlock(){
    const p=camera.position.clone();p.y-=getPlayerHeight()+.002*playerScale;
    return isTinyMode()?getMicroType(microCellAt(p.x,p.y,p.z)):getBlock(Math.round(p.x),Math.round(p.y),Math.round(p.z));
}
function bounceOnSlime(before,fallSpeed){
    if(creativeFlying||fallSpeed>=-.5*playerScale||camera.position.y>before.y||velocity.y!==0||playerStandingBlock()!==SLIME_ID)return false;
    resetFallTracking();velocity.y=Math.min(12*playerScale,Math.max(3*playerScale,-fallSpeed*.8));return true;
}
