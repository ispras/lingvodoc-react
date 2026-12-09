import React, { useEffect, useRef } from "react";

import promoVideo from "../../images/LingvoDoc_promo_ISP_RAS_Open_16x9_v10.mp4";
import girlWithBooks from "../../images/girl_with_books.png";

import "./promo-video.scss";

// Plays the promo clip once at least 2/3 of its height is visible, pauses when less is visible.
const VISIBLE_HEIGHT_RATIO = 2 / 3;

const PromoVideo = () => {
  const videoRef = useRef(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) {
      return undefined;
    }

    const updatePlayback = entry => {
      const { top, bottom, height } = entry.boundingClientRect;
      // The viewport is the page scroll container (.pusher), which fills the window below the navbar.
      const rootTop = entry.rootBounds ? entry.rootBounds.top : 0;
      const rootBottom = entry.rootBounds ? entry.rootBounds.bottom : window.innerHeight;
      const visibleHeight = Math.max(0, Math.min(bottom, rootBottom) - Math.max(top, rootTop));

      if (height > 0 && visibleHeight / height >= VISIBLE_HEIGHT_RATIO) {
        const playPromise = video.play();
        if (playPromise && typeof playPromise.catch === "function") {
          // Autoplay can be rejected when the browser requires muted playback; ignore it.
          playPromise.catch(() => {});
        }
      } else if (!video.paused) {
        video.pause();
      }
    };

    const observer = new IntersectionObserver(entries => entries.forEach(updatePlayback), {
      threshold: Array.from({ length: 21 }, (_item, index) => index / 20)
    });

    observer.observe(video);

    return () => observer.disconnect();
  }, []);

  return (
    <div className="promo-video">
      <video className="promo-video__element" ref={videoRef} src={promoVideo} controls playsInline preload="metadata" />
      <img className="promo-video__girl" src={girlWithBooks} alt="" />
    </div>
  );
};

export default PromoVideo;
