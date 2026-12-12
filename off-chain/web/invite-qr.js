import qrcode from "qrcode-generator"

export function drawInviteQr(canvas, inviteUrl) {
  const qr=qrcode(0,"M")
  qr.addData(inviteUrl,"Byte")
  qr.make()
  const modules=qr.getModuleCount(), quiet=4, scale=16
  canvas.width=canvas.height=(modules+2*quiet)*scale
  const ctx=canvas.getContext("2d")
  ctx.fillStyle="#fff"
  ctx.fillRect(0,0,canvas.width,canvas.height)
  ctx.fillStyle="#14101e"
  for(let row=0;row<modules;row++) for(let col=0;col<modules;col++){
    if(qr.isDark(row,col)) ctx.fillRect((col+quiet)*scale,(row+quiet)*scale,scale,scale)
  }
}

export function invitePoster(qrCanvas,title) {
  const poster=document.createElement("canvas"), width=qrCanvas.width
  poster.width=width
  poster.height=width+132
  const ctx=poster.getContext("2d")
  ctx.fillStyle="#fff"
  ctx.fillRect(0,0,width,poster.height)
  ctx.drawImage(qrCanvas,0,0)
  ctx.textAlign="center"
  ctx.fillStyle="#21172b"
  ctx.font="bold 36px sans-serif"
  ctx.fillText(title,width/2,width+34,width-72)
  ctx.fillStyle="#64417d"
  ctx.font="24px sans-serif"
  ctx.fillText("Cardano Preprod",width/2,width+84)
  return poster
}
