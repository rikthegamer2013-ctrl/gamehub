import { useEffect, useRef, useState } from 'react';

/** Full-screen camera. onPhoto gets the picture as a File. */
export default function Camera({ onPhoto, onClose }) {
  const video = useRef(null);
  const [facing, setFacing] = useState('environment'); // the back camera, where there is one
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [many, setMany] = useState(false);

  useEffect(() => {
    let gone = false;
    let stream = null;
    setReady(false);
    setError('');
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported');
        const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: facing, width: { ideal: 1920 }, height: { ideal: 1080 } } });
        if (gone) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        video.current.srcObject = s;
        await video.current.play().catch(() => {});
        const cams = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
        if (!gone) setMany(cams.length > 1);
      } catch (e) {
        if (gone) return;
        setError(
          e.name === 'NotAllowedError'
            ? 'The camera is blocked. Allow it for this site in your browser settings, or use the button below.'
            : 'No camera found, or another app is using it.',
        );
      }
    })();
    // the camera light goes off as soon as this closes
    return () => {
      gone = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [facing]);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const shoot = () => {
    const v = video.current;
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d').drawImage(v, 0, 0);
    c.toBlob((b) => b && onPhoto(new File([b], 'photo.jpg', { type: 'image/jpeg' })), 'image/jpeg', 0.9);
  };

  return (
    <div className="camera" role="dialog" aria-label="Camera">
      {error ? (
        <div className="camera-error">
          <p>{error}</p>
          {/* on phones and tablets this opens the device's own camera app */}
          <label className="btn primary">
            <span>Open the camera app</span>
            <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => e.target.files[0] && onPhoto(e.target.files[0])} />
          </label>
        </div>
      ) : (
        <video ref={video} className={facing === 'user' ? 'mirror' : ''} playsInline muted onLoadedMetadata={() => setReady(true)} />
      )}
      <div className="camera-bar">
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        {!error && <button type="button" className="shutter" onClick={shoot} disabled={!ready} title="Take the photo" />}
        {many && !error ? <button type="button" className="btn" onClick={() => setFacing(facing === 'user' ? 'environment' : 'user')}>🔄 Flip</button> : <span />}
      </div>
    </div>
  );
}
