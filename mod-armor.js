// mod-armor.js — 可穿戴的方形铠甲：六件部件、点击自动穿戴、金属碰撞声、行走铠甲声与装备 HUD。
const ARMOR_PIECES=[
    {key:'glove',id:443,name:'手套铠甲',alias:['Glove Armor','手套','护手铠甲']},
    {key:'helmet',id:444,name:'头盔铠甲',alias:['Helmet Armor','头盔','头盔甲']},
    {key:'body',id:445,name:'身体铠甲',alias:['Body Armor','胸口铠甲','胸甲','身体甲']},
    {key:'legs',id:446,name:'腿部铠甲',alias:['Leg Armor','腿甲','护腿铠甲']},
    {key:'socks',id:447,name:'袜子铠甲',alias:['Sock Armor','袜子甲','铠袜']},
    {key:'shoes',id:448,name:'鞋子铠甲',alias:['Boot Armor','靴子铠甲','鞋甲']}
];
const equippedArmor=new Set();
const ARMOR_BLOCKED_CAUSES=new Set(['attack','arrow','mob','hostile']);
let armorStepAccum=0,armorHud=null,armorOverlay=null;

function armorIconCanvas(key){
    const canvas=document.createElement('canvas');canvas.width=canvas.height=16;const c=canvas.getContext('2d');
    const steel='#b9c6ce',light='#e4edf2',dark='#7d8b94',edge='#4d585f',strap='#8a5b34';
    const rect=(x,y,w,h,color)=>{c.fillStyle=color;c.fillRect(x,y,w,h);};
    if(key==='helmet'){rect(3,3,10,7,steel);rect(3,3,10,2,light);rect(2,6,1,5,dark);rect(13,6,1,5,dark);rect(4,10,3,2,dark);rect(9,10,3,2,dark);rect(6,6,4,2,edge);rect(3,1,10,1,light);}
    else if(key==='body'){rect(3,3,10,9,steel);rect(1,4,2,5,dark);rect(13,4,2,5,dark);rect(3,3,10,1,light);rect(6,6,4,3,edge);rect(4,12,8,1,dark);}
    else if(key==='glove'){rect(4,5,8,7,steel);rect(4,5,8,1,light);rect(3,7,1,4,dark);rect(12,7,1,4,dark);rect(5,11,6,2,dark);rect(6,2,1,3,strap);rect(9,2,1,3,strap);}
    else if(key==='legs'){rect(4,2,8,4,steel);rect(4,2,8,1,light);rect(4,6,3,8,dark);rect(9,6,3,8,dark);rect(4,6,1,8,steel);rect(9,6,1,8,steel);}
    else if(key==='socks'){rect(5,4,6,6,steel);rect(5,4,6,1,light);rect(5,10,6,3,dark);rect(5,12,7,2,dark);}
    else{rect(4,6,8,5,steel);rect(4,6,8,1,light);rect(3,10,10,3,edge);rect(3,11,10,1,dark);rect(12,8,2,3,strap);}
    return canvas;
}
function armorPieceById(id){return ARMOR_PIECES.find(piece=>piece.id===id)||null;}
function armorWorn(){return equippedArmor.size>0;}
function armorBlocksDamage(cause){return armorWorn()&&ARMOR_BLOCKED_CAUSES.has(cause);}
function armorClank(rate=.62,gain=.3){
    if(typeof playWorldRecording!=='function')return;
    playWorldRecording('hard_place',{gain,rate,duration:.24,lowpass:1500,filterQ:1.4});
}
function ensureArmorHud(){
    if(armorHud&&document.body.contains(armorHud))return armorHud;
    armorHud=document.createElement('div');armorHud.id='armor-hud';armorHud.hidden=true;
    armorHud.style.cssText='position:fixed;left:14px;bottom:132px;display:flex;flex-direction:column;gap:4px;z-index:900;pointer-events:none;font:12px/1.2 system-ui,sans-serif;color:#e9f3f7;text-shadow:0 1px 2px #000';
    document.body.append(armorHud);return armorHud;
}
function renderArmorHud(){
    const hud=ensureArmorHud();hud.replaceChildren();
    for(const piece of ARMOR_PIECES){
        if(!equippedArmor.has(piece.key))continue;
        const row=document.createElement('div');
        row.style.cssText='display:flex;align-items:center;gap:6px;background:rgba(18,26,32,.62);border:1px solid rgba(150,210,235,.45);border-radius:6px;padding:3px 7px';
        const img=document.createElement('img');img.src=piece.icon;img.alt='';img.style.cssText='width:16px;height:16px;image-rendering:pixelated';
        const label=document.createElement('span');label.textContent=piece.name;
        row.append(img,label);hud.append(row);
    }
    hud.hidden=!equippedArmor.size;
}
function refreshArmorOverlay(){
    if(typeof heldItemGroup==='undefined'||!heldItemGroup)return;
    if(armorOverlay&&armorOverlay.parent)armorOverlay.parent.remove(armorOverlay);
    armorOverlay=null;
    const rig=heldItemGroup.children[0],arm=rig?.userData?.gripArm;
    if(!arm||!equippedArmor.has('glove'))return;
    const material=new THREE.MeshLambertMaterial({color:equippedArmor.has('body')?0xb3c2cb:0x97a6b0});
    const box=new THREE.Mesh(new THREE.BoxGeometry(.3,.26,.3),material);
    box.position.set(0,-.02,0);box.userData.armorOverlay=true;
    arm.add(box);armorOverlay=box;
}
function equipArmorPiece(piece){
    if(!piece)return false;
    if(equippedArmor.has(piece.key)){
        equippedArmor.delete(piece.key);armorClank(.85,.2);
        if(typeof showToast==='function')showToast(piece.name+' 已脱下');
    }else{
        equippedArmor.add(piece.key);armorClank(.6,.34);
        if(typeof showToast==='function')showToast(piece.name+' 已穿上');
    }
    renderArmorHud();refreshArmorOverlay();
    return true;
}
function installArmorHooks(){
    if(typeof window.updateHeldItem3D==='function'&&!window.updateHeldItem3D.armorHooked){
        const base=window.updateHeldItem3D;
        const wrapped=function(){const result=base.apply(this,arguments);refreshArmorOverlay();return result;};
        wrapped.armorHooked=true;window.updateHeldItem3D=wrapped;
    }
    if(typeof window.updateFootstepSound==='function'&&!window.updateFootstepSound.armorHooked){
        const base=window.updateFootstepSound;
        const wrapped=function(before,grounded){
            const result=base.apply(this,arguments);
            if(!armorWorn()||!grounded||typeof camera==='undefined')return result;
            const distance=Math.hypot(camera.position.x-before.x,camera.position.z-before.z);
            const scale=typeof playerScale==='number'?playerScale:1;
            if(distance>2*Math.max(scale,.01)){armorStepAccum=0;return result;}
            armorStepAccum+=distance;
            if(armorStepAccum<1.65*Math.max(scale,.01))return result;
            armorStepAccum=0;
            if(typeof playWorldRecording==='function')playWorldRecording('hard_place',{gain:.085,rate:1.35+Math.random()*.25,duration:.13,lowpass:2600});
            return result;
        };
        wrapped.armorHooked=true;window.updateFootstepSound=wrapped;
    }
    if(typeof window.chooseCatalogItem==='function'&&!window.chooseCatalogItem.armorHooked){
        const base=window.chooseCatalogItem;
        const wrapped=function(id){const piece=armorPieceById(Number(id));if(piece)return equipArmorPiece(piece);return base.apply(this,arguments);};
        wrapped.armorHooked=true;window.chooseCatalogItem=wrapped;
    }
    if(typeof window.selectSlot==='function'&&!window.selectSlot.armorHooked){
        const base=window.selectSlot;
        const wrapped=function(slot){const mapping=typeof getInventorySlotMapping==='function'?getInventorySlotMapping():{};const piece=armorPieceById(Number(mapping?.[slot]));if(piece)return equipArmorPiece(piece);return base.apply(this,arguments);};
        wrapped.armorHooked=true;window.selectSlot=wrapped;
    }
}
function initArmor(){
    for(const piece of ARMOR_PIECES){
        NATURE_ITEMS[piece.id]=piece.name;
        TOOL_ITEMS.push(piece.id);
        const canvas=armorIconCanvas(piece.key);piece.icon=canvas.toDataURL();
        const map=new THREE.CanvasTexture(canvas);map.magFilter=map.minFilter=THREE.NearestFilter;
        materials[piece.id]=new THREE.MeshLambertMaterial({map,transparent:true,alphaTest:.5});
        itemIcons.set(piece.id,piece.icon);
        const slot=document.createElement('button');slot.className='slot';slot.id='inv-'+(piece.id-12);slot.title=piece.name;
        const img=document.createElement('img');img.alt='';img.src=piece.icon;slot.prepend(img);
        document.getElementById('tab-weapon').append(slot);
        for(const alias of [piece.name,...piece.alias])COMMAND_ITEMS[alias]=piece.id;
    }
    installArmorHooks();renderArmorHud();
}
