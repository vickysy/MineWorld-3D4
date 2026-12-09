(function installStartupGuard() {
    let ready=false,failed=false;
    const loader=document.getElementById('world-loading');
    function fail(error,source='') {
        if(failed)return;
        failed=true;
        loader.hidden=false;
        loader.dataset.failed='true';
        loader.setAttribute('aria-busy','false');
        loader.setAttribute('role','alert');
        loader.querySelector('h2').textContent='Could not load the game';
        document.getElementById('loading-stage').textContent='A game module failed. Retry or restore a previous code change.';
        document.getElementById('loading-progress').hidden=true;
        document.getElementById('loading-percent').hidden=true;
        document.getElementById('loading-retry').hidden=false;
        let file='';
        try{file=new URL(source,location.href).pathname.split('/').pop();}catch{}
        const details=document.getElementById('loading-error');
        details.textContent=(source&&file?file+': ':'')+String(error?.message||error||'Unknown startup error').slice(0,300);
        details.hidden=false;
        document.getElementById('loading-recovery').hidden=!(location.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(location.hostname));
    }
    function onError(event) {
        if(ready)return;
        if(event.target?.tagName==='SCRIPT')fail('Could not load this script.',event.target.src);
        else if(event instanceof ErrorEvent)fail(event.error||event.message,event.filename);
    }
    window.addEventListener('error',onError,true);
    window.gameStartup=Object.freeze({
        get failed(){return failed;},
        get ready(){return ready;},
        fail,
        complete(){if(!failed){ready=true;window.removeEventListener('error',onError,true);}}
    });
})();
