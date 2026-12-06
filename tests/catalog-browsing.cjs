const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');

(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
 try{
  const page=await browser.newPage({viewport:{width:1200,height:800}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>requestAnimationFrame=()=>0);
  await page.goto(process.env.GAME_URL||pathToFileURL(path.resolve(__dirname,'../game3d.html')).href,{timeout:120000});
  await page.waitForFunction(()=>expansionReady&&!worldLoading,null,{polling:50});
  await page.getByRole('button',{name:'Creative',exact:true}).click();
  await page.getByRole('button',{name:'Plains',exact:true}).click();
  await page.getByRole('button',{name:'Start Game',exact:true}).click();
  await page.waitForFunction(()=>isGameStarted&&!worldLoading&&controls.isLocked,null,{polling:50});
  await page.keyboard.press('e');
  await page.locator('#inventory-ui').waitFor({state:'visible'});

  for(const viewport of [{width:1200,height:800},{width:390,height:844}]){
   await page.setViewportSize(viewport);
   await page.getByRole('button',{name:'Blocks',exact:true}).click();
   assert.equal(await page.locator('#catalog-search').inputValue(),'');
   assert.deepEqual(await page.locator('#tab-build > .catalog-item').evaluateAll(items=>items.slice(0,2).map(el=>Number(el.dataset.item))),[254,253]);
   for(const [id,index] of [[254,0],[253,1]]){
    const item=page.locator('#inv-'+(id-12));
    assert(await item.evaluate(el=>{
     const r=el.getBoundingClientRect(),panel=document.getElementById('inventory-ui').getBoundingClientRect(),footer=document.getElementById('catalog-footer').getBoundingClientRect();
     const img=el.querySelector('img');
     return r.top>=panel.top&&r.bottom<=Math.min(panel.bottom,footer.top,innerHeight)&&r.left>=0&&r.right<=innerWidth&&el.scrollWidth<=el.clientWidth+1&&img.complete&&img.naturalWidth>0;
    }),'Block thumbnail is visible without searching or scrolling: '+id+' at '+viewport.width);
    await item.click();
    await page.locator('#inventory-hotbar [data-index="'+index+'"]').click();
    assert.equal(await page.evaluate(()=>currentBlock),id);
    assert.deepEqual(await page.evaluate(i=>hotbarItems[i],index),{id,count:64});
   }
   await page.getByRole('button',{name:'Blocks',exact:true}).click();
   await page.evaluate(()=>{renderer.render(scene,camera);});
   await page.screenshot({path:'/private/tmp/mc-catalog-browsing-'+viewport.width+'.png'});

   await page.getByRole('button',{name:'Redstone',exact:true}).click();
   assert.equal(await page.locator('#tab-redstone > .catalog-item').first().getAttribute('data-item'),'255');
   await page.locator('#inv-243').click();await page.locator('#inventory-hotbar [data-index="2"]').click();
   assert.equal(await page.evaluate(()=>currentBlock),255);
   await page.getByRole('button',{name:'Blocks',exact:true}).click();
   assert.equal(await page.locator('#inventory-ui').evaluate(el=>el.scrollTop),0,'Switching tabs returns to the first row');
  }

  await page.locator('#catalog-search').fill('Ice');
  assert(await page.locator('#inv-241').isVisible(),'Optional search still works');
  await page.getByRole('button',{name:'Blocks',exact:true}).click();
  assert.equal(await page.locator('#catalog-search').inputValue(),'');
  assert(await page.locator('#inv-242').isVisible(),'Changing category clears the search filter');
  await page.evaluate(()=>{gameMode='survival';updateHotbarUI();});
  await page.locator('#inv-241').click();
  assert.equal(await page.locator('#catalog-recipes .recipe-row').count(),1,'Ice survival recipe remains accessible');
  await page.locator('#inv-242').click();
  assert.equal(await page.locator('#catalog-recipes .recipe-row').count(),1,'Slime survival recipe remains accessible');
  assert.deepEqual(errors,[]);
  console.log('PASS: no-search browsing, first-row thumbnails, hotbar assignment, sticky piston category, mobile fit and survival recipes.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
