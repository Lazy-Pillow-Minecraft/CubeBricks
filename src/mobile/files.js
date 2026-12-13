export const androidFiles = globalThis.CubeBricksAndroid;

export function blobBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function imageSourceBlob(source) {
  const inline = /^data:(image\/[\w.+-]+);base64,(.*)$/is.exec(source);
  if (inline) return new Blob([Uint8Array.from(atob(inline[2]), (byte) => byte.charCodeAt(0))], { type: inline[1] });
  return (await fetch(source)).blob();
}

export async function saveAndroidFile(content, name, type) {
  const data = await blobBase64(new Blob([content], { type }));
  const id = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    const onResult = ({ detail }) => {
      if (detail.id !== id) return;
      removeEventListener('cubebricks:save-result', onResult);
      if (detail.error) reject(new Error(detail.error));
      else resolve(detail.saved);
    };
    addEventListener('cubebricks:save-result', onResult);
    try {
      androidFiles.save(id, name, type, data);
    } catch (error) {
      removeEventListener('cubebricks:save-result', onResult);
      reject(error);
    }
  });
}
