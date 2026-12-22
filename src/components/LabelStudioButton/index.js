import React, { useContext, useEffect, useState } from "react";
import { Button } from "semantic-ui-react";
import PropTypes from "prop-types";

import TranslationContext from "Layout/TranslationContext";

// Public Label Studio projects pages, opened in a new browser tab.
const LABEL_STUDIO_ORIGIN = "http://83.149.198.244";

// Requests go through the same-origin proxy (nginx / webpack dev server) to avoid
// mixed-content blocking when the app itself is served over HTTPS.
const LABEL_STUDIO_PROXY_BASE = "/labelstudio";

export const getLabelStudioUrl = port =>
  port ? `${LABEL_STUDIO_ORIGIN}:${port}/projects?page=1` : null;

const LabelStudioButton = ({ port }) => {
  const getTranslation = useContext(TranslationContext);
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    setAvailable(false);
    if (!port) return undefined;

    let cancelled = false;
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;

    const check = async () => {
      try {
        const resp = await fetch(`${LABEL_STUDIO_PROXY_BASE}/${port}/api/projects`, {
          signal: controller ? controller.signal : undefined
        });
        if (!resp.ok) return;
        const data = await resp.json().catch(() => null);
        const count =
          data && typeof data.count === "number"
            ? data.count
            : data && Array.isArray(data.results)
              ? data.results.length
              : 0;
        if (!cancelled) setAvailable(count > 0);
      } catch (e) {
        // Link is unreachable or the request was aborted: keep the button disabled.
      }
    };
    check();

    return () => {
      cancelled = true;
      if (controller) controller.abort();
    };
  }, [port]);

  const labelStudioUrl = getLabelStudioUrl(port);

  const openLabelStudio = () => {
    if (!labelStudioUrl || !available) return;
    window.open(labelStudioUrl, "_blank", "noopener,noreferrer");
  };

  return (
    <Button className="lingvo-button-violet" disabled={!available} onClick={openLabelStudio}>
      {getTranslation("Label Studio")}
    </Button>
  );
};

LabelStudioButton.propTypes = {
  port: PropTypes.number
};

LabelStudioButton.defaultProps = {
  port: null
};

export default LabelStudioButton;
