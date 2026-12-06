import QRCode from 'qrcode';

export async function qrStringToDataUrl(qr: string): Promise<string> {
  // Genera una imagen en memoria para la UI; no se guarda ni se registra.
  return QRCode.toDataURL(qr, {
    errorCorrectionLevel: 'M',
    margin: 1,
    width: 320,
  });
}
