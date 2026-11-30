from pathlib import Path
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox'])
    page=b.new_page(viewport={'width':1366,'height':900}); errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    root=Path(__file__).resolve().parents[1]
    html=(root/'index.html').read_text().replace('<script src="config.js"></script><script src="app.js"></script>','')
    page.set_content(html)
    page.evaluate("""() => {for(const k of ['localStorage','sessionStorage']){const m=new Map();Object.defineProperty(window,k,{value:{getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)},configurable:true})}window.UBEE_CONFIG={}}""")
    page.add_script_tag(content=(root/'app.js').read_text());page.get_by_text('Coba demo mahasiswa').click();page.get_by_text('Rice Bowl Ayam Mentai',exact=True).wait_for();assert page.locator('.product').count()==8
    assert page.get_by_role('button',name='Toko Saya',exact=True).count()==0  # mahasiswa bukan seller
    page.locator('.product').first.get_by_text('+ Keranjang').click();page.get_by_role('button',name='Keranjang',exact=True).click();page.get_by_role('button',name='Checkout',exact=True).click();page.locator('[name=pickup]').fill('Lobi UIB');page.locator('#checkout input[type=checkbox]').check();page.get_by_text('Ya, buat pesanan').click();page.get_by_text('Menunggu Konfirmasi',exact=True).wait_for()
    page.get_by_role('button',name='Akun',exact=True).click();page.get_by_role('button',name='Keluar',exact=True).click();page.get_by_role('button',name='Masuk',exact=True).first.click();page.get_by_text('Penjual contoh',exact=True).click();assert page.get_by_role('button',name='Toko Saya',exact=True).count()==1;page.get_by_text('Pesanan masuk',exact=True).click();page.on('dialog',lambda d:d.accept());page.get_by_role('button',name='Dikonfirmasi',exact=True).click();page.get_by_text('Dikonfirmasi',exact=True).wait_for()
    page.get_by_role('button',name='Akun',exact=True).click();page.get_by_role('button',name='Keluar',exact=True).click()
    page.get_by_role('button',name='Masuk',exact=True).first.click();page.get_by_text('Developer',exact=True).click()
    assert page.get_by_role('button',name='Developer',exact=True).count()==1 and page.get_by_role('button',name='Toko Saya',exact=True).count()==0
    page.get_by_role('button',name='Akun',exact=True).click();page.get_by_role('button',name='Keluar',exact=True).click()
    page.get_by_text('Coba demo mahasiswa').click();page.get_by_role('button',name='UBee Assistant').click();page.get_by_text('Makanan di bawah 20000').click();page.get_by_text('Ini produk yang tersedia',exact=False).wait_for()
    page.set_viewport_size({'width':390,'height':844});page.locator('.chatbox .close').click();assert page.evaluate('document.documentElement.scrollWidth <= innerWidth');assert not errors,errors
    b.close();print('PASS: roles (mahasiswa/seller/developer), catalog, checkout, seller confirmation, chatbot, mobile width; no browser errors')
