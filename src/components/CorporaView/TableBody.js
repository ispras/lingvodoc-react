import React from "react";
import { Table } from "semantic-ui-react";
import PropTypes from "prop-types";
import { onlyUpdateForKeys } from "recompose";

import { compositeIdToString as id2str } from "utils/compositeId";

import Row from "./Row";

const TableBody = ({ entries, offset, ...rest }) => {

  return (
    <Table.Body>
      {entries.map((entry, index) => (
        <Row
          entries={entries}
          /* Stable key: a row must keep its component instance when entries are reordered during
             drag-and-drop. Otherwise the dragged row is remounted, and react-dnd's pinned drag
             source keeps the stale 'entries' array, which leads to wrong ordering neighbors. */
          key={id2str(entry.id)}
          index={index}
          id={entry.id}
          entry={entry}
          /* Ordering number is a position in the whole perspective, not in the current page. */
          number={(offset + index + 1).toString()}
          {...rest}
        />
      ))}
    </Table.Body>
  );
};

TableBody.propTypes = {
  offset: PropTypes.number,
  perspectiveId: PropTypes.array.isRequired,
  entries: PropTypes.array.isRequired,
  columns: PropTypes.array.isRequired,
  mode: PropTypes.string.isRequired,
  entitiesMode: PropTypes.string.isRequired,
  actions: PropTypes.array,
  selectEntries: PropTypes.bool,
  checkEntries: PropTypes.bool,
  selectedEntries: PropTypes.array,
  selectedRows: PropTypes.array,
  checkedRow: PropTypes.object,
  checkedColumn: PropTypes.object,
  checkedAll: PropTypes.object,
  onEntrySelect: PropTypes.func,
  onCheckRow: PropTypes.func,
  resetCheckedRow: PropTypes.func,
  resetCheckedColumn: PropTypes.func,
  resetCheckedAll: PropTypes.func,
  reRender: PropTypes.func,
};

TableBody.defaultProps = {
  offset: 0,
  actions: [],
  selectEntries: false,
  checkEntries: false,
  selectedEntries: [],
  selectedRows: [],
  checkedRow: null,
  checkedColumn: null,
  checkedAll: null,
  onEntrySelect: () => {},
  onCheckRow: () => {},
  resetCheckedRow: () => {},
  resetCheckedColumn: () => {},
  resetCheckedAll: () => {},
  reRender: () => console.log('Fake refetch')
};

export default onlyUpdateForKeys([
  "perspectiveId",
  "entries",
  "mode",
  "selectedEntries",
  "selectedRows",
  "checkedRow",
  "checkedColumn",
  "checkedAll"
])(TableBody);
