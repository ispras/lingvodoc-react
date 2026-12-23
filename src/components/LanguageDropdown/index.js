import React, { useContext } from "react";
import { Dropdown } from "semantic-ui-react";
import PropTypes from "prop-types";

import TranslationContext from "Layout/TranslationContext";

import "./styles.scss";

// All option labels share one grid cell: hidden copies size the trigger to the
// longest translated label, so the dropdown and its menu have a fixed width.
const LanguageDropdown = ({ className, languages, value, disabled, onChange }) => {
  const getTranslation = useContext(TranslationContext);

  const options = languages.map(({ key, label }) => ({
    key,
    value: key,
    text: getTranslation(label)
  }));

  return (
    <Dropdown
      className={className}
      selection
      compact
      options={options}
      value={value}
      disabled={disabled}
      onChange={onChange}
      trigger={
        <span className="lingvo-language-trigger">
          {options.map(option => (
            <span
              key={option.key}
              className={option.value === value ? "lingvo-language-value" : "lingvo-language-sizer"}
              aria-hidden={option.value === value ? undefined : true}
            >
              {option.text}
            </span>
          ))}
        </span>
      }
    />
  );
};

LanguageDropdown.propTypes = {
  className: PropTypes.string,
  languages: PropTypes.arrayOf(
    PropTypes.shape({
      key: PropTypes.string.isRequired,
      label: PropTypes.string.isRequired
    })
  ).isRequired,
  value: PropTypes.string.isRequired,
  disabled: PropTypes.bool,
  onChange: PropTypes.func.isRequired
};

LanguageDropdown.defaultProps = {
  className: undefined,
  disabled: false
};

export default LanguageDropdown;
