import React, { useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Input, Pagination as SemanticPagination } from "semantic-ui-react";
import PropTypes from "prop-types";

import TranslationContext from "Layout/TranslationContext";

import "./style.scss";

const Pagination = ({
  urlBased,
  activePage,
  pageSize = 20,
  totalItems,
  showTotal,
  onPageChanged,
  onPageSizeChanged,
  style,
  className
}) => {
  const getTranslation = useContext(TranslationContext);

  const [searchParams, setSearchParams] = useSearchParams();
  const currentPage = useMemo(() => {
    if (urlBased) {
      const pageNum = parseInt(searchParams.get("page"));
      return isNaN(pageNum) ? 1 : pageNum;
    } else {
      return activePage === undefined ? 1 : activePage;
    }
  }, [activePage, searchParams, urlBased]);

  const [goto, setGoto] = useState("");

  const [pageSizeInput, setPageSizeInput] = useState(String(pageSize));

  // Keep the editable field in sync if the page size is changed from outside.
  useEffect(() => {
    setPageSizeInput(String(pageSize));
  }, [pageSize]);

  const pageChanged = useCallback(
    newPage => {
      if (urlBased) {
        searchParams.set("page", newPage);
        setSearchParams(searchParams);
      }
      onPageChanged(newPage);
    },
    [onPageChanged, searchParams, setSearchParams, urlBased]
  );

  const applyPageSize = useCallback(() => {
    const newPageSize = parseInt(pageSizeInput, 10);

    if (isNaN(newPageSize) || newPageSize < 1) {
      // Revert an empty or invalid value to the actual page size.
      setPageSizeInput(String(pageSize));
      return;
    }

    setPageSizeInput(String(newPageSize));

    if (onPageSizeChanged && newPageSize !== pageSize) {
      onPageSizeChanged(newPageSize);
      // With the new page size the current page may be out of range, so we go to the first page.
      pageChanged(1);
    }
  }, [pageSizeInput, pageSize, onPageSizeChanged, pageChanged]);

  const totalPages = useMemo(() => Math.ceil(totalItems / pageSize), [pageSize, totalItems]);

  const gotoPage = useCallback(() => {
    let pageNum = parseInt(goto);
    if (isNaN(pageNum)) {
      setGoto("");
    } else {
      pageNum = Math.max(Math.min(totalPages, pageNum), 1);
      setGoto("");
      pageChanged(pageNum);
    }
  }, [goto, pageChanged, totalPages]);

  const pageSizeEditable = typeof onPageSizeChanged === "function";

  // If the page size is editable, the block stays visible even when there is only one page,
  // otherwise changing the size to a value larger than the number of items would hide it for good.
  if (totalPages <= 1 && !pageSizeEditable) {
    return null;
  }

  return (
    <div className={(className && `lingvo-pagination-block ${className}`) || `lingvo-pagination-block`} style={style}>
      {(showTotal || pageSizeEditable) && (
        <div className="lingvo-pagination-block__total">
          {showTotal && `${getTranslation("Total items")}: ${totalItems}`}
          {pageSizeEditable && (
            <span className="lingvo-pagination-block__page-size">
              {`${getTranslation("Items per page")}:`}
              <Input
                value={pageSizeInput}
                onChange={(_event, { value }) => {
                  // At most 3 digits are allowed in the page size field.
                  if (/^\d{0,3}$/.test(value)) {
                    setPageSizeInput(value);
                  }
                }}
                onKeyPress={event => {
                  if (event.key === "Enter") {
                    applyPageSize();
                  }
                }}
                onBlur={applyPageSize}
                style={{ marginLeft: "8px", maxWidth: "64px" }}
                className="lingvo-input"
                aria-label={getTranslation("Items per page")}
              />
            </span>
          )}
        </div>
      )}
      {totalPages > 1 && (
        <div className="lingvo-pagination-block__pages">
          <SemanticPagination
            className="lingvo-pagination"
            activePage={currentPage}
            totalPages={totalPages}
            onPageChange={(_event, { activePage: newPage }) => pageChanged(newPage)}
            nextItem={
              (currentPage === totalPages && { "aria-label": "Next item", content: ">", disabled: true }) || {
                "aria-label": "Next item",
                content: ">"
              }
            }
            prevItem={
              (currentPage === 1 && { "aria-label": "Previous item", content: "<", disabled: true }) || {
                "aria-label": "Previous item",
                content: "<"
              }
            }
            firstItem={
              (currentPage === 1 && { "aria-label": "First item", content: "«", disabled: true }) || {
                "aria-label": "First item",
                content: "«"
              }
            }
            lastItem={
              (currentPage === totalPages && { "aria-label": "Last item", content: "»", disabled: true }) || {
                "aria-label": "Last item",
                content: "»"
              }
            }
          />
        </div>
      )}
      {totalPages > 1 && (
        <div className="lingvo-pagination-block__goto">
          {getTranslation("Go to page")}
          <Input
            value={goto}
            onChange={(_event, { value }) => setGoto(value)}
            onKeyPress={event => {
              if (event.key === "Enter") {
                gotoPage();
              }
            }}
            onBlur={gotoPage}
            style={{ marginLeft: "10px", maxWidth: "58px" }}
            className="lingvo-input"
          />
        </div>
      )}
    </div>
  );
};

Pagination.propTypes = {
  urlBased: PropTypes.bool,
  activePage: PropTypes.number,
  pageSize: PropTypes.number,
  totalItems: PropTypes.number.isRequired,
  showTotal: PropTypes.bool,
  onPageChanged: PropTypes.func.isRequired,
  onPageSizeChanged: PropTypes.func,
  style: PropTypes.object,
  className: PropTypes.string
};

export default Pagination;
