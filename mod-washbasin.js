// Makes the existing washbasin (id 86) genuinely usable: running-water audio, splash and foam,
// plus a real "Wash Hands" action. Existing panel, power flag and bucket filling are preserved.
const WASHBASIN_ID=86;
const washbasinBaseBuild=buildExtraFurniture, washbasinBasePanel=openExtraFurniture, washbasinBaseUpdate=updateExtraFurniture;
let washbasinSoundTimer=0;

// Assign wrappers after capturing the originals; declarations would hoist over them.
buildExtraFurniture=function buildWashbasinFurniture(group,id,data) {
    washbasinBaseBuild(group,id,data);
    if(id!==WASHBASIN_ID)return;
    const foam=new THREE.Group();foam.visible=false;group.add(foam);
    for(let i=0;i<12;i++) {
        const bubble=addModelBox(foam,0.05+(i%3)*0.014,0.05,0.05+(i%2)*0.012,0xf3fbff,0,0.42,0.06);
        bubble.material.transparent=true;bubble.material.opacity=0.78;bubble.material.depthWrite=false;bubble.userData.seed=i*0.7;
    }
    group.userData.washFoam=foam;
    const splash=new THREE.Group();splash.visible=false;group.add(splash);
    for(let i=0;i<8;i++) {
        const drop=addModelBox(splash,0.02,0.035,0.02,0xcdeeff,0,0.42,0.06);
        drop.material.transparent=true;drop.material.opacity=0.85;drop.material.depthWrite=false;drop.userData.seed=i*0.9;
    }
    group.userData.washSplash=splash;
};

function washbasinStartWash(record) {
    const data=record.data;
    if(!data.on){showToast('Turn the tap on first.');return false;}
    if((data.washing||0)>0)return false;
    data.washing=2.8;homeChanged(record);playSound('swim');showToast('Washing hands...');return true;
}

openExtraFurniture=function openWashbasinFurniture(record,content,button) {
    if(record.id!==WASHBASIN_ID)return washbasinBasePanel(record,content,button);
    const data=record.data,label=document.createElement('label'),tap=document.createElement('input');
    tap.type='checkbox';tap.checked=!!data.on;
    tap.onchange=()=>{
        data.on=tap.checked;data.redstone=false;if(!data.on)data.washing=0;
        playSound('swim');homeChanged(record);openFurniturePanel(record);
    };
    label.append(tap,document.createTextNode(' Tap'));content.appendChild(label);
    const status=document.createElement('p');
    status.textContent=(data.washing||0)>0?'Washing hands...':data.on?'Water running.':'Tap is off.';
    content.appendChild(status);
    button('Wash Hands',()=>{if(washbasinStartWash(record))status.textContent='Washing hands...';});
    button('Fill Bucket',()=>fillHomeWaterBucket(data));
};

updateExtraFurniture=function updateWashbasinFurniture(model,data,delta) {
    washbasinBaseUpdate(model,data,delta);
    const foam=model.userData.washFoam;if(!foam)return;
    const splash=model.userData.washSplash,running=!!data.on;
    if((data.washing||0)>0) {
        data.washing=Math.max(0,data.washing-delta);
        if(data.washing===0) {data.washing=0;playSound('swim');showToast('Hands washed.');}
    }
    const washing=(data.washing||0)>0;
    foam.visible=washing;
    if(foam.visible) {
        model.userData.foamTime=(model.userData.foamTime||0)+delta;
        foam.children.forEach((bubble,i)=>{
            const t=(model.userData.foamTime*0.9+bubble.userData.seed)%1;
            bubble.position.set(Math.sin(i*2.1)*0.11*(1-t*0.3),0.42+t*0.16,0.06+Math.cos(i*1.7)*0.09*(1-t*0.4));
            bubble.scale.setScalar(0.7+Math.sin(t*Math.PI)*0.9);
        });
    }
    splash.visible=running;
    if(splash.visible) {
        splash.userData.time=(splash.userData.time||0)+delta;
        splash.children.forEach((drop,i)=>{
            const t=(splash.userData.time*2.2+i/splash.children.length)%1;
            drop.position.set(Math.sin(i*2.4)*t*0.05,0.615-t*t*0.19,0.06+Math.cos(i*2.4)*t*0.04);
        });
    }
    if(running&&model.position.distanceToSquared(camera.position)<64) {
        washbasinSoundTimer-=delta;
        if(washbasinSoundTimer<=0) {
            washbasinSoundTimer=1.5;
            playWorldRecording('swim',{position:model.position,gain:0.05,rate:1.35,duration:0.7,lowpass:3000});
        }
    }
};
