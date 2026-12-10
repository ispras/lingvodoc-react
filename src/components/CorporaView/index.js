import React, { useState } from "react";
import { DndProvider } from "react-dnd";
import { HTML5Backend } from "react-dnd-html5-backend";
import { connect } from "react-redux";
import { Button, Dimmer, Header, Icon, Table } from "semantic-ui-react";
import { gql } from "@apollo/client";
import { graphql, withApollo } from "@apollo/client/react/hoc";
import update from "immutability-helper";
import { isEqual } from "lodash";
import PropTypes from "prop-types";
import { branch, compose, renderComponent } from "recompose";
import { bindActionCreators } from "redux";
import styled from "styled-components";

import ApproveModal from "components/ApproveModal";
import JoinMarkupsModal from "components/JoinMarkupsModal";
import CompareModal from "components/CompareModal";
import Pagination from "components/Pagination";
import Placeholder from "components/Placeholder";
import { openModal, closeModal } from "ducks/modals";
import {
  addLexicalEntry,
  removeAddedLexes,
  resetAddedLexes,
  resetEntriesSelection,
  resetOrderedSortByField,
  selectLexicalEntry,
  setOrderedSortByField
} from "ducks/perspective";
import TranslationContext from "Layout/TranslationContext";
import { compositeIdToString as id2str } from "utils/compositeId";
import smoothScroll from "utils/smoothscroll";

import TableBody from "./TableBody";
import TableHeader from "./TableHeader";

const ROWS_PER_PAGE = 20;

const ModalContentWrapper = styled("div")`
  min-height: 15vh;
`;

export const queryPerspective = gql`
  query queryPerspective1($id: LingvodocID!) {
    perspective(id: $id) {
      id
      translations
      columns {
        id
        field_id
        parent_id
        self_id
        position
        field {
          id
          translations
          # NOTE: this field of this query is not used, but it needs to stay here because otherwise on showing
          # of CognateAnalysisModal the query's data gets invalidated and we have to refetch it, see
          # corresponding comments in PerspectiveViewWrapper and languageQuery of CognateAnalysisModal, and
          # fetching another translation for fields doesn't slow down everything noticeably.
          english_translation: translation(locale_id: 2)
          data_type
          data_type_translation_gist_id
        }
      }
    }
  }
`;

/*
 * If you modify this query by adding field to 'entities', please modify query 'connectedQuery' in
 * src/components/GroupingTagModal/graphql.js accordingly, see comment there.
 */
export const queryLexicalEntries = gql`
  query queryPerspective2(
    $id: LingvodocID!
    $entitiesMode: String!
    $filter: String
    $sortingField: LingvodocID
    $isEditMode: Boolean
    $isCaseSens: Boolean
    $isAscending: Boolean
    $isRegexp: Boolean
    $offset: Int
    $limit: Int
    $createdEntries: [LingvodocID]
  ) {
    perspective(id: $id) {
      id
      translations
      perspective_page(
        mode: $entitiesMode
        filter: $filter
        sort_by_field: $sortingField
        is_edit_mode: $isEditMode
        is_case_sens: $isCaseSens
        is_ascending: $isAscending
        is_regexp: $isRegexp
        offset: $offset
        limit: $limit
        created_entries: $createdEntries
      ) {
        entries_total
        lexical_entries {
          id
          parent_id
          created_at
          marked_for_deletion
          entities(mode: $entitiesMode) {
            id
            parent_id
            field_id
            link_id
            self_id
            created_at
            locale_id
            content
            published
            accepted
            additional_metadata {
              link_perspective_id
              markups
            }
            is_subject_for_parsing
          }
        }
      }
    }
  }
`;

const updateLexgraphMutation = gql`
  mutation updateLexgraph($id: LingvodocID!, $lexgraph_before: String!, $lexgraph_after: String!) {
    update_entity_content(id: $id, lexgraph_before: $lexgraph_before, lexgraph_after: $lexgraph_after) {
      triumph
    }
  }
`;

const updateEntityParentMutation = gql`
  mutation updateEntityParent($id: LingvodocID!, $new_parent_id: LingvodocID!) {
    update_entity(id: $id, new_parent_id: $new_parent_id) {
      entity
      triumph
    }
  }
`;

const createLexicalEntryMutation = gql`
  mutation createLexicalEntry($id: LingvodocID!, $entitiesMode: String!) {
    create_lexicalentry(perspective_id: $id) {
      lexicalentry {
        id
        parent_id
        created_at
        marked_for_deletion
        entities(mode: $entitiesMode) {
          id
          parent_id
          field_id
          link_id
          self_id
          created_at
          locale_id
          content
          published
          accepted
          additional_metadata {
            link_perspective_id
          }
          is_subject_for_parsing
        }
      }
    }
  }
`;

const createEntityMutation = gql`
  mutation createEntity($parent_id: LingvodocID!, $field_id: LingvodocID!, $lexgraph_after: String) {
    create_entity(parent_id: $parent_id, field_id: $field_id, lexgraph_after: $lexgraph_after) {
      entity {
        id
        parent_id
        field_id
        link_id
        self_id
        created_at
        locale_id
        content
        published
        accepted
        additional_metadata {
          link_perspective_id
        }
        is_subject_for_parsing
      }
    }
  }
`;

const mergeLexicalEntriesMutation = gql`
  mutation mergeEntries($groupList: [[LingvodocID]]!) {
    merge_bulk(group_list: $groupList, publish_any: false, async_execution: false) {
      triumph
    }
  }
`;

const removeLexicalEntriesMutation = gql`
  mutation removeLexicalEntries($ids: [LingvodocID]!) {
    bulk_delete_lexicalentry(ids: $ids) {
      deleted_entries {
        id
      }
      triumph
    }
  }
`;

const TableComponent = ({
  columns,
  perspectiveId,
  entitiesMode,
  entries,
  mode,
  selectEntries,
  selectedEntries,
  onEntrySelect,
  reRender,
  /* eslint-disable react/prop-types */
  selectAllEntries,
  selectAllIndeterminate,
  selectAllChecked,
  onAllEntriesSelect,
  showEntryId,
  selectDisabled,
  selectDisabledIndeterminate,
  disabledEntrySet,
  disabledHeader,
  removeSelectionEntrySet,
  /*  eslint-enable react/prop-types */
  actions
}) => {
  return (
    <div style={{ overflowY: "auto" }}>
      <Table celled padded className="lingvo-perspective-table">
        <TableHeader
          columns={columns}
          entries={entries}
          selectEntries={selectEntries}
          selectedEntries={selectedEntries}
          onEntrySelect={onEntrySelect}
          selectAllEntries={selectAllEntries}
          selectAllIndeterminate={selectAllIndeterminate}
          selectAllChecked={selectAllChecked}
          onAllEntriesSelect={onAllEntriesSelect}
          showEntryId={showEntryId}
          selectDisabled={selectDisabled}
          selectDisabledIndeterminate={selectDisabledIndeterminate}
          disabled={disabledHeader}
          actions={actions}
          mode={mode}
        />
        <TableBody
          perspectiveId={perspectiveId}
          entitiesMode={entitiesMode}
          entries={entries}
          columns={columns}
          mode={mode}
          actions={actions}
          selectEntries={selectEntries}
          selectedEntries={selectedEntries}
          onEntrySelect={onEntrySelect}
          showEntryId={showEntryId}
          selectDisabled={selectDisabled}
          selectDisabledIndeterminate={selectDisabledIndeterminate}
          disabledEntrySet={disabledEntrySet}
          removeSelectionEntrySet={removeSelectionEntrySet}
          reRender={reRender}
        />
      </Table>
    </div>
  );
};

TableComponent.propTypes = {
  columns: PropTypes.array.isRequired,
  perspectiveId: PropTypes.array.isRequired,
  entitiesMode: PropTypes.string.isRequired,
  entries: PropTypes.array.isRequired,
  mode: PropTypes.string.isRequired,
  selectEntries: PropTypes.bool,
  selectedEntries: PropTypes.array,
  onEntrySelect: PropTypes.func,
  actions: PropTypes.array,
  reRender: PropTypes.func
};

TableComponent.defaultProps = {
  actions: [],
  selectEntries: false,
  selectedEntries: [],
  onEntrySelect: () => {},
  reRender: () => console.log("Fake refetch")
};

class P extends React.Component {
  constructor(props) {
    super(props);

    this.state = {
      checkedRow: null,
      checkedColumn: null,
      checkedAll: null,
      cards: [],
      move: false,
      mutation: { loading: false },
      dnd_enabled: true,
      entriesTotal: 0
    };

    this.onCheckRow = this.onCheckRow.bind(this);
    this.resetCheckedRow = this.resetCheckedRow.bind(this);
    this.onCheckColumn = this.onCheckColumn.bind(this);
    this.resetCheckedColumn = this.resetCheckedColumn.bind(this);
    this.onCheckAll = this.onCheckAll.bind(this);
    this.resetCheckedAll = this.resetCheckedAll.bind(this);
    this.removeEntries = this.removeEntries.bind(this);
  }

  componentDidMount() {
    this.props.resetAddedLexes();
  }

  componentDidUpdate(prevProps) {
    const { data, createdEntries, page, filter } = this.props;

    if (!data.perspective) {
      return;
    }

    if (data !== prevProps.data) {
      this.setState({ entriesTotal: !data.error ? data.perspective.perspective_page.entries_total : 0 });
    }

    // We clear createdEntries if page was switched, no filter was used and it was not changed
    if (createdEntries.length && page !== prevProps.page && !filter && filter === prevProps.filter) {
      this.props.resetAddedLexes();
    }
  }

  resetCheckedRow() {
    this.setState({
      checkedRow: null
    });
  }

  resetCheckedColumn() {
    this.setState({
      checkedColumn: null
    });
  }

  resetCheckedAll() {
    this.setState({
      checkedAll: null
    });
  }

  onCheckRow(entry, checked) {
    if (entry) {
      entry.checkedRow = checked;
    }

    this.setState({
      checkedRow: entry,
      checkedColumn: null,
      checkedAll: null
    });
  }

  onCheckColumn(column, checked) {
    if (column) {
      column.checkedColumn = checked;
    }

    this.setState({
      checkedColumn: column,
      checkedRow: null,
      checkedAll: null
    });
  }

  onCheckAll(checked) {
    this.setState({
      checkedAll: { checkedAll: checked },
      checkedRow: null,
      checkedColumn: null
    });
  }

  async removeEntries() {
    const {
      id,
      entitiesMode,
      filter,
      isEditMode,
      isCaseSens,
      isRegexp,
      isAscending,
      sortingField,
      createdEntries,
      limit,
      offset,
      removeLexicalEntries,
      selectedEntries,
      removeAddedLexes: removeCreatedLexes,
      resetEntriesSelection: resetSelection
    } = this.props;

    const query_args = {
      id,
      entitiesMode,
      filter,
      isEditMode,
      isCaseSens,
      isRegexp,
      isAscending,
      sortingField,
      createdEntries,
      limit,
      offset
    };

    /* Removing entries shifts positions (and so ordering markers) of all following pages.
     * We refetch the current page, and other pages are refetched on navigation (see 'fetchPolicy' below). */
    removeLexicalEntries({
      variables: { ids: selectedEntries },
      refetchQueries: [{ query: queryLexicalEntries, variables: query_args }],
      awaitRefetchQueries: true
    }).then(() => {
      removeCreatedLexes(selectedEntries);
      resetSelection();
    });
  }

  render() {
    const {
      id,
      className,
      mode,
      entitiesMode,
      page,
      data,
      filter,
      sortByField,
      columns,
      setSortByField,
      resetSortByField,
      createEntity,
      createLexicalEntry,
      mergeLexicalEntries,
      updateLexgraph,
      addLexicalEntry: addCreatedEntry,
      selectLexicalEntry: onEntrySelect,
      resetEntriesSelection: resetSelection,
      openModal: openNewModal,
      closeModal: closeNewModal,
      createdEntries,
      selectedEntries,
      user,
      reRender,
      activeDndProvider,
      limit,
      offset,
      changePage,
      isEditMode,
      isCaseSens,
      isRegexp,
      isAscending,
      sortingField,
      client
    } = this.props;

    const query_args = {
      id,
      entitiesMode,
      filter,
      isEditMode,
      isCaseSens,
      isRegexp,
      isAscending,
      sortingField,
      limit,
      offset,
      createdEntries
    };
    const { loading, error } = data;
    const { loading: changing } = this.state.mutation;

    if (loading || changing || (!loading && !error && !data.perspective)) {
      return (
        <Dimmer active style={{ minHeight: "600px", background: "none" }}>
          <Header as="h2" icon>
            <Icon name="spinner" loading className="lingvo-spinner" />
          </Header>
        </Dimmer>
      );
    }

    const lexicalEntries = !error ? data.perspective.perspective_page.lexical_entries : [];
    const { entriesTotal } = this.state;

    const lexgraph_column = !error ? columns.find(col => col.field.english_translation === "Order") : null;
    const lexgraph_field_id = lexgraph_column ? lexgraph_column.field_id : null;

    const get_lexgraph_entity = lexentry_id_source => {
      const lexentry = lexentry_id_source ? lexicalEntries.find(le => isEqual(le.id, lexentry_id_source)) : null;
      return lexentry ? lexentry.entities.find(e => isEqual(e.field_id, lexgraph_field_id)) : null;
    };

    const get_lexgraph_marker = lexentry_id_source => {
      const lexgraph_entity = get_lexgraph_entity(lexentry_id_source);
      return lexgraph_entity ? lexgraph_entity.content || "" : "";
    };

    const setSort = (field, order) => {
      setSortByField(field, order);
      this.setState({ dnd_enabled: false }, () => console.log("dnd_enabled: ", this.state.dnd_enabled));
    };

    const resetSort = () => {
      resetSortByField();
      this.setState({ dnd_enabled: true }, () => console.log("dnd_enabled: ", this.state.dnd_enabled));
    };

    const addEntry = async lexgraph_min => {
      /* Will need a valid ordering field and a valid minimal ordering marker of the current page. */

      if (!lexgraph_field_id) {
        window.logger.err(`Invalid ordering field id ${lexgraph_field_id}.`);
        return;
      }

      if (!lexgraph_min && lexgraph_min !== "") {
        window.logger.err(`Invalid minimal ordering marker ${lexgraph_min}.`);
        return;
      }

      const { data: d } = await createLexicalEntry({
        variables: {
          id,
          entitiesMode
        }
      });

      if (d.loading || d.error) {
        return;
      }

      const {
        create_lexicalentry: { lexicalentry }
      } = d;

      let entryMarker = lexgraph_min;

      /* For entries not on the first page, calculate marker between pages to keep entry on current page. */
      if (offset > 0) {
        try {
          /* Fetch the last entry from the previous page to get its marker. */
          const prevPageQuery = await client.query({
            query: queryLexicalEntries,
            variables: {
              ...query_args,
              offset: offset - limit,
              createdEntries: []
            }
          });

          const prevPageEntries = prevPageQuery.data.perspective.perspective_page.lexical_entries;
          if (prevPageEntries.length > 0) {
            const lastEntryPrevPage = prevPageEntries[prevPageEntries.length - 1];
            const lastMarkerPrevPage = get_lexgraph_marker(lastEntryPrevPage.id);

            /* Calculate marker between previous page's last entry and current page's min. */
            if (lastMarkerPrevPage) {
              entryMarker = `${lastMarkerPrevPage}~${lexgraph_min}`;
            }
          }
        } catch (err) {
          window.logger.err(`Error fetching previous page for marker calculation: ${err}`);
        }
      }

      /* Created entries are shown at the top of the current page, and the page is refetched with them. */
      addCreatedEntry(lexicalentry);

      await createEntity({
        variables: {
          parent_id: lexicalentry.id,
          field_id: lexgraph_field_id,
          lexgraph_after: entryMarker
        },
        /* Refetching the current page, so that positions and ordering markers are recalculated. */
        refetchQueries: [
          {
            query: queryLexicalEntries,
            variables: { ...query_args, createdEntries: [...createdEntries, lexicalentry.id] }
          }
        ],
        awaitRefetchQueries: true
      });
    };

    const mergeEntries = () => {
      const groupList = [selectedEntries];
      mergeLexicalEntries({
        variables: {
          groupList
        },
        refetchQueries: [
          {
            query: queryLexicalEntries,
            variables: query_args
          }
        ]
      }).then(() => {
        resetSelection();
        this.setState({ entriesTotal: entriesTotal - selectedEntries.length + 1 });
      });
    };

    const onApprove = () => {
      openNewModal(ApproveModal, { perspectiveId: id, mode });
    };

    const onJoinMarkups = () => {
      openNewModal(JoinMarkupsModal, { perspectiveId: id });
    };

    const onCompare = () => {
      openNewModal(CompareModal, { perspectiveId: id, columns: fieldsText, entries: entries });
    };

    const created_id_str_set = {};

    for (const entry of createdEntries) {
      created_id_str_set[id2str(entry)] = null;
    }

    // Put newly created entries at the top of page.
    const newEntries = lexicalEntries.filter(e =>
      Object.prototype.hasOwnProperty.call(created_id_str_set, id2str(e.id))
    );

    const pageEntries = lexicalEntries.filter(
      entry => !Object.prototype.hasOwnProperty.call(created_id_str_set, id2str(entry.id))
    );

    const entries = lexicalEntries;

    const lexgraph_min = () => {
      if (!lexgraph_field_id) {
        return null;
      }

      let min_res = "";
      for (let i = 0; i < entries.length; i++) {
        const result = get_lexgraph_marker(entries[i].id);
        if (result && (!min_res || result < min_res)) {
          min_res = result;
        }
      }

      return min_res;
    };

    const dragAndDropEntries = (lexentry_id_source, lexentry_id_before, lexentry_id_after) => {
      /* Need a valid source lexical entry and at least one of preceeding/succeeding entries. */

      if (!lexentry_id_source || (!lexentry_id_before && !lexentry_id_after)) {
        this.setState({
          cards: []
        });

        return;
      }

      /* Will need a valid ordering field. */

      if (!lexgraph_field_id) {
        window.logger.err(`Invalid ordering field id ${lexgraph_field_id}.`);

        this.setState({
          cards: []
        });

        return;
      }

      const entity = get_lexgraph_entity(lexentry_id_source);

      let lexgraph_before = get_lexgraph_marker(lexentry_id_before);
      let lexgraph_after = get_lexgraph_marker(lexentry_id_after);

      /* In case we somehow are drag-and-dropping between two entries without ordering markers. */

      const current_lexgraph_min = lexgraph_min();

      if (!current_lexgraph_min && current_lexgraph_min !== "") {
        window.logger.err(`Invalid minimal ordering marker "${current_lexgraph_min}".`);

        this.setState({
          cards: []
        });

        return;
      }

      if (lexgraph_after < current_lexgraph_min) lexgraph_after = current_lexgraph_min;

      /* If for some reason the entry being moved does not have an ordering marker, we create one. */

      if (!entity) {
        createEntity({
          variables: {
            parent_id: lexentry_id_source,
            field_id: lexgraph_field_id,
            lexgraph_after
          },
          /* The entry's position changes once it gets a marker, so the current page is refetched. */
          refetchQueries: [{ query: queryLexicalEntries, variables: query_args }],
          awaitRefetchQueries: true
        });

        this.setState({
          cards: []
        });

        return;
      }

      /* Standard lexical entry ordering move. */

      updateLexgraph({
        variables: {
          id: entity.id,
          lexgraph_before,
          lexgraph_after
        },
        refetchQueries: [
          {
            query: queryLexicalEntries,
            variables: query_args
          }
        ],
        awaitRefetchQueries: true
      }).then(
        data => {
          this.setState({
            cards: []
          });
        },
        error => {
          this.setState({
            cards: []
          });
        }
      );
    };

    const e = [...newEntries, ...pageEntries];

    // join fields and columns
    // {
    //   column_id = column.id
    //   position = column.position
    //   self_id = column.self_id
    //   ...field
    // }
    const fields = columns.map(column => {
      const field = column.field;
      return {
        ...field,
        self_id: column.self_id,
        column_id: column.id,
        position: column.position
      };
    });
    /* eslint-disable no-shadow */
    function approveDisableCondition(entries) {
      return (
        entries.length === 0 ||
        entries.every(entry =>
          entry.entities.every(entity => (mode === "publish" ? entity.published === true : entity.accepted === true))
        )
      );
    }
    /* eslint-enable no-shadow */
    const isAuthenticated = user && user.user.id;

    const isTableLanguages = JSON.stringify(id) === JSON.stringify([4839, 2]);

    const isTableLanguagesPublish = mode === "publish" && isTableLanguages;

    const selectedRows = [];
    const selectedColumns = [];

    const items = (this.state.move && pageEntries) || e;

    const checkedRow = this.state.checkedRow;
    const checkedColumn = this.state.checkedColumn;
    const checkedAll = this.state.checkedAll;

    /* isTableLanguagesPublish */
    if (isTableLanguagesPublish) {
      const selectedRowsSet = new Set();
      const selectedColumnsSet = new Set();

      if (checkedAll) {
        if (checkedAll.checkedAll) {
          items.forEach(item => {
            selectedRowsSet.add(item.id);
          });
        } else {
          items.forEach(item => {
            selectedRowsSet.delete(item.id);
          });
        }
      } else {
        items.forEach(item => {
          const allRowsSelected = item.entities.every(i => {
            return i.published;
          });

          if (allRowsSelected) {
            selectedRowsSet.add(item.id);
          } else {
            selectedRowsSet.delete(item.id);
          }
        });

        if (checkedRow) {
          if (checkedRow.checkedRow) {
            selectedRowsSet.add(checkedRow.id);
          } else {
            selectedRowsSet.delete(checkedRow.id);
          }
        }
      }

      selectedRowsSet.forEach(value => {
        selectedRows.push(value);
      });

      fields.forEach(column => {
        const elems = [];

        items.forEach(item => {
          const columnEntities = item.entities.filter(i => {
            return JSON.stringify(i.field_id) === JSON.stringify(column.id);
          });

          if (columnEntities.length) {
            elems.push(columnEntities);
          }
        });

        const allColumnsSelected =
          (elems.length &&
            elems.every(elem => {
              return elem.length && elem[0].published;
            })) ||
          false;

        if (allColumnsSelected) {
          selectedColumnsSet.add(column.id);
        } else {
          selectedColumnsSet.delete(column.id);
        }
      });

      if (checkedColumn) {
        if (checkedColumn.checkedColumn) {
          selectedColumnsSet.add(checkedColumn.id);
        } else {
          selectedColumnsSet.delete(checkedColumn.id);
        }
      }

      selectedColumnsSet.forEach(value => {
        selectedColumns.push(value);
      });
    }
    /* /isTableLanguagesPublish */

    const moveListItem = (dragIndex, hoverIndex, prevCards) => {
      this.setState({
        cards: update(prevCards, {
          $splice: [
            [dragIndex, 1],
            [hoverIndex, 0, prevCards[dragIndex]]
          ]
        })
      });

      this.setState({ move: true });
    };

    function* allEntriesGenerator() {
      yield* newEntries;
      yield* entries;
    }

    const fieldsText = fields?.filter(elem => {
      return elem.data_type === "Text";
    });

    return (
      <div
        style={{ overflowY: "auto" }}
        className={(mode === "edit" && "lingvo-scrolling-tab lingvo-scrolling-tab_edit") || "lingvo-scrolling-tab"}
      >
        {(mode === "edit" ||
          (mode === "publish" && isAuthenticated) ||
          (mode === "contributions" && isAuthenticated)) && (
          <div className="lingvo-perspective-buttons">
            {mode === "edit" && fieldsText.length > 2 && (
              <Button
                icon={<i className="lingvo-icon lingvo-icon_check" />}
                content={this.context("Compare")}
                onClick={onCompare}
                className="lingvo-button-green lingvo-perspective-button"
              />
            )}
            {mode === "edit" && (
              <Button
                icon={<i className="lingvo-icon lingvo-icon_check" />}
                content={this.context("Join markups")}
                onClick={onJoinMarkups}
                className="lingvo-button-green lingvo-perspective-button"
              />
            )}
            {mode === "edit" && (
              <Button
                icon={<i className="lingvo-icon lingvo-icon_add" />}
                content={this.context("Add lexical entry")}
                onClick={() => addEntry(lexgraph_min())}
                className="lingvo-button-green lingvo-perspective-button"
              />
            )}
            {mode === "edit" && (
              <Button
                icon={<i className="lingvo-icon lingvo-icon_delete" />}
                content={this.context("Remove lexical entries")}
                onClick={this.removeEntries}
                disabled={selectedEntries.length < 1}
                className="lingvo-button-red lingvo-perspective-button"
              />
            )}
            {mode === "edit" && (
              <Button
                icon={<i className="lingvo-icon lingvo-icon_add" />}
                content={this.context("Merge lexical entries")}
                onClick={mergeEntries}
                disabled={selectedEntries.length < 2}
                className="lingvo-button-green lingvo-perspective-button"
              />
            )}
            {mode === "publish" && isAuthenticated && (
              <Button
                icon={<i className="lingvo-icon lingvo-icon_check" />}
                content={this.context("Publish Entities")}
                disabled={approveDisableCondition(entries)}
                onClick={onApprove}
                className="lingvo-button-green lingvo-perspective-button"
              />
            )}
            {mode === "contributions" && isAuthenticated && (
              <Button
                icon={<i className="lingvo-icon lingvo-icon_check" />}
                content={this.context("Accept Contributions")}
                disabled={approveDisableCondition(entries)}
                onClick={onApprove}
                className="lingvo-button-green lingvo-perspective-button"
              />
            )}
          </div>
        )}

        <div className="lingvo-scrolling-tab__table">
          {activeDndProvider && (
            <DndProvider backend={HTML5Backend}>
              <Table celled padded className={`${className} lingvo-perspective-table`}>
                <TableHeader
                  columns={fields}
                  sortByField={sortByField}
                  onSortModeChange={(fieldId, order) => setSort(fieldId, order)}
                  onSortModeReset={() => resetSort()}
                  selectEntries={mode === "edit"}
                  entries={(this.state.cards.length && this.state.cards) || items}
                  checkEntries={isTableLanguagesPublish}
                  selectedRows={selectedRows}
                  selectedColumns={selectedColumns}
                  onCheckColumn={this.onCheckColumn}
                  onCheckAll={this.onCheckAll}
                  mode={mode}
                  dnd_enabled={this.state.dnd_enabled}
                />
                <TableBody
                  perspectiveId={id}
                  entitiesMode={entitiesMode}
                  offset={offset}
                  entries={(this.state.cards.length && this.state.cards) || items}
                  allEntriesGenerator={allEntriesGenerator}
                  columns={fields}
                  mode={mode}
                  selectEntries={mode === "edit"}
                  checkEntries={isTableLanguagesPublish}
                  selectedEntries={selectedEntries}
                  selectedRows={selectedRows}
                  checkedRow={checkedRow}
                  checkedColumn={checkedColumn}
                  checkedAll={checkedAll}
                  onCheckRow={this.onCheckRow}
                  resetCheckedRow={this.resetCheckedRow}
                  resetCheckedColumn={this.resetCheckedColumn}
                  resetCheckedAll={this.resetCheckedAll}
                  onEntrySelect={onEntrySelect}
                  reRender={reRender}
                  moveListItem={moveListItem}
                  dragAndDropEntries={dragAndDropEntries}
                  dnd_enabled={this.state.dnd_enabled}
                  queryArgs={query_args}
                />
              </Table>
            </DndProvider>
          )}
        </div>

        <Pagination
          urlBased={!filter.length}
          activePage={page}
          pageSize={ROWS_PER_PAGE}
          totalItems={entriesTotal}
          showTotal
          onPageChanged={newPage => {
            if (changePage) {
              changePage(newPage);
            }
            const scrollContainer = document.querySelector(".lingvo-scrolling-tab__table");
            smoothScroll(0, 0, null, scrollContainer);
            if (isTableLanguagesPublish) {
              this.resetCheckedColumn();
              this.resetCheckedAll();
            }
          }}
          className="lingvo-pagination-block_perspective"
        />
      </div>
    );
  }
}

P.contextType = TranslationContext;

P.propTypes = {
  id: PropTypes.array.isRequired,
  className: PropTypes.string.isRequired,
  page: PropTypes.number.isRequired,
  mode: PropTypes.string.isRequired,
  entitiesMode: PropTypes.string.isRequired,
  filter: PropTypes.string,
  data: PropTypes.object.isRequired,
  sortByField: PropTypes.object,
  columns: PropTypes.array.isRequired,
  setSortByField: PropTypes.func.isRequired,
  resetSortByField: PropTypes.func.isRequired,
  addLexicalEntry: PropTypes.func.isRequired,
  createEntity: PropTypes.func.isRequired,
  createLexicalEntry: PropTypes.func.isRequired,
  mergeLexicalEntries: PropTypes.func.isRequired,
  removeLexicalEntries: PropTypes.func.isRequired,
  updateLexgraph: PropTypes.func.isRequired,
  selectLexicalEntry: PropTypes.func.isRequired,
  resetEntriesSelection: PropTypes.func.isRequired,
  resetAddedLexes: PropTypes.func.isRequired,
  removeAddedLexes: PropTypes.func.isRequired,
  openModal: PropTypes.func.isRequired,
  closeModal: PropTypes.func.isRequired,
  createdEntries: PropTypes.array.isRequired,
  selectedEntries: PropTypes.array.isRequired,
  user: PropTypes.object.isRequired,
  reRender: PropTypes.func,
  activeDndProvider: PropTypes.bool,
  client: PropTypes.object,
  limit: PropTypes.number,
  offset: PropTypes.number,
  changePage: PropTypes.func,
  isEditMode: PropTypes.bool,
  isCaseSens: PropTypes.bool,
  isRegexp: PropTypes.bool,
  isAscending: PropTypes.bool,
  sortingField: PropTypes.array
};

P.defaultProps = {
  filter: "",
  sortByField: null
};

const PerspectiveView = compose(
  connect(
    ({ user, perspective: { orderedSortByField, createdEntries, selectedEntries } }) => ({
      user,
      sortByField: orderedSortByField,
      selectedEntries,
      createdEntries: createdEntries.map(lex => lex.id),
      sortingField: orderedSortByField?.field,
      isAscending: (orderedSortByField?.order ?? "a") === "a"
    }),
    dispatch =>
      bindActionCreators(
        {
          addLexicalEntry,
          resetAddedLexes,
          removeAddedLexes,
          setSortByField: setOrderedSortByField,
          resetSortByField: resetOrderedSortByField,
          selectLexicalEntry,
          resetEntriesSelection,
          openModal,
          closeModal
        },
        dispatch
      ),
    (stateProps, dispatchProps, ownProps) => ({
      ...ownProps,
      ...stateProps,
      ...dispatchProps,
      sortingField: stateProps.sortingField ?? ownProps.sortingField
    })
  ),
  graphql(createEntityMutation, { name: "createEntity" }),
  graphql(createLexicalEntryMutation, { name: "createLexicalEntry" }),
  graphql(mergeLexicalEntriesMutation, { name: "mergeLexicalEntries" }),
  graphql(removeLexicalEntriesMutation, { name: "removeLexicalEntries" }),
  graphql(updateLexgraphMutation, { name: "updateLexgraph" }),
  graphql(queryLexicalEntries, {
    options: props => ({
      notifyOnNetworkStatusChange: true,
      /* Every page is a separate cache entry, and after add/remove/reorder the cached pages are stale
       * (positions and markers on following pages change), so we always fetch the page from the server. */
      fetchPolicy: "network-only",
      variables: {
        id: props.id,
        entitiesMode: props.entitiesMode,
        filter: props.filter,
        isEditMode: props.isEditMode,
        isCaseSens: props.isCaseSens,
        isRegexp: props.isRegexp,
        isAscending: props.isAscending,
        sortingField: props.sortingField,
        limit: props.limit,
        offset: props.offset,
        createdEntries: props.createdEntries
      }
    })
  }),
  withApollo
)(P);

export const queryLexicalEntry = gql`
  query queryLexicalEntry($perspectiveId: LingvodocID!) {
    perspective(id: $perspectiveId) {
      id
      translations
      columns {
        id
        field_id
        parent_id
        self_id
        position
        field {
          id
          translations
          data_type
          data_type_translation_gist_id
        }
      }
    }
  }
`;

const LexicalEntryViewBase = ({
  perspectiveId,
  entries,
  mode,
  entitiesMode,
  data,
  selectEntries,
  selectedEntries,
  onEntrySelect,
  /* eslint-disable react/prop-types */
  selectAllEntries,
  selectAllIndeterminate,
  selectAllChecked,
  onAllEntriesSelect,
  showEntryId,
  selectDisabled,
  selectDisabledIndeterminate,
  disabledEntrySet,
  disabledHeader,
  removeSelectionEntrySet,
  /*  eslint-enable react/prop-types */
  actions
}) => {
  const { loading, error } = data;

  if (loading || (!loading && !error && !data.perspective)) {
    return (
      <Dimmer active style={{ minHeight: "15vh", background: "none" }}>
        <Header as="h2" icon>
          <Icon name="spinner" loading />
        </Header>
      </Dimmer>
    );
  }

  const {
    perspective: { columns }
  } = data;

  const fields = columns.map(column => {
    const field = column.field;
    return {
      ...field,
      self_id: column.self_id,
      column_id: column.id,
      position: column.position
    };
  });

  return (
    <TableComponent
      perspectiveId={perspectiveId}
      entitiesMode={entitiesMode}
      entries={entries}
      columns={fields}
      mode={mode}
      actions={actions}
      selectEntries={selectEntries}
      selectedEntries={selectedEntries}
      onEntrySelect={onEntrySelect}
      selectAllEntries={selectAllEntries}
      selectAllIndeterminate={selectAllIndeterminate}
      selectAllChecked={selectAllChecked}
      onAllEntriesSelect={onAllEntriesSelect}
      showEntryId={showEntryId}
      selectDisabled={selectDisabled}
      selectDisabledIndeterminate={selectDisabledIndeterminate}
      disabledEntrySet={disabledEntrySet}
      disabledHeader={disabledHeader}
      removeSelectionEntrySet={removeSelectionEntrySet}
    />
  );
};

LexicalEntryViewBase.propTypes = {
  perspectiveId: PropTypes.array.isRequired,
  entries: PropTypes.array.isRequired,
  mode: PropTypes.string.isRequired,
  entitiesMode: PropTypes.string.isRequired,
  data: PropTypes.shape({
    loading: PropTypes.bool.isRequired,
    error: PropTypes.object,
    perspective: PropTypes.object
  }).isRequired,
  selectEntries: PropTypes.bool,
  selectedEntries: PropTypes.array,
  onEntrySelect: PropTypes.func,
  actions: PropTypes.array
};

LexicalEntryViewBase.defaultProps = {
  actions: [],
  selectEntries: false,
  selectedEntries: [],
  onEntrySelect: () => {}
};

export const queryLexicalEntriesByIds = gql`
  query queryLexicalEntry($perspectiveId: LingvodocID!, $entriesIds: [LingvodocID]!, $entitiesMode: String!) {
    perspective(id: $perspectiveId) {
      id
      translations
      columns {
        id
        field_id
        parent_id
        self_id
        position
        field {
          id
          translations
          data_type
          data_type_translation_gist_id
        }
      }
      lexical_entries(mode: $entitiesMode, ids: $entriesIds) {
        id
        parent_id
        created_at
        entities(mode: $entitiesMode) {
          id
          parent_id
          field_id
          link_id
          self_id
          created_at
          locale_id
          content
          published
          accepted
          additional_metadata {
            link_perspective_id
          }
        }
      }
    }
  }
`;

const LexicalEntryViewBaseByIds = ({ perspectiveId, mode, entitiesMode, data, actions }) => {
  const { loading, error } = data;

  if (loading || (!loading && !error && !data.perspective)) {
    return (
      <ModalContentWrapper>
        <Dimmer active style={{ minHeight: "15vh", background: "none" }}>
          <Header as="h2" icon>
            <Icon name="spinner" loading />
          </Header>
        </Dimmer>
      </ModalContentWrapper>
    );
  }

  if (!data || !data.perspective) {
    return null;
  }

  const {
    perspective: { columns, lexical_entries: entries }
  } = data;

  const fields = columns.map(column => {
    const field = column.field;
    return {
      ...field,
      self_id: column.self_id,
      column_id: column.id,
      position: column.position
    };
  });

  const reRender = () => {
    data.refetch();
    console.log("Refetched 'queryLexicalEntriesByIds'");
  };

  return (
    <TableComponent
      perspectiveId={perspectiveId}
      entitiesMode={entitiesMode}
      entries={entries}
      columns={fields}
      mode={mode}
      actions={actions}
      reRender={reRender}
    />
  );
};

LexicalEntryViewBaseByIds.propTypes = {
  perspectiveId: PropTypes.array.isRequired,
  entriesIds: PropTypes.array.isRequired,
  mode: PropTypes.string.isRequired,
  entitiesMode: PropTypes.string.isRequired,
  data: PropTypes.shape({
    loading: PropTypes.bool.isRequired,
    error: PropTypes.object,
    perspective: PropTypes.object
  }).isRequired,
  actions: PropTypes.array
};

LexicalEntryViewBaseByIds.defaultProps = {
  actions: []
};

export const LexicalEntryView = graphql(queryLexicalEntry, {
  options: { notifyOnNetworkStatusChange: true }
})(LexicalEntryViewBase);

export const LexicalEntryByIds = compose(
  graphql(queryLexicalEntriesByIds, {
    options: { notifyOnNetworkStatusChange: true }
  })
)(LexicalEntryViewBaseByIds);

const PerspectiveViewWrapper = ({
  id,
  className,
  mode,
  entitiesMode,
  page,
  data,
  filter,
  sortByField,
  isCaseSens,
  isRegexp,
  activeDndProvider,
  changePage
}) => {
  if (data.error) {
    return null;
  }

  if (data.perspective === undefined) {
    /* If we refetch data of this perspective with a different set of column fields during initialization
     * of CognateAnalysisModal, data.perspective becomes undefined and errors and query refetching ensue.
     *
     * See additional info in comment on 'languageQuery' from CognateAnalysis modal.
     *
     * This shouldn't happen anymore, but just in case, if this happens, we refetch the data ourselves,
     * which at least precludes the errors and corresponding waste of time on re-initialization of some
     * components. */

    data.refetch();
    return null;
  }

  const {
    perspective: { columns }
  } = data;

  const reRender = () => {
    data.refetch();
    console.log("Refetched 'queryPerspective'");
  };

  // By default corpora entries are ordered by the 'Order' column, if it exists.
  const lexgraph_column = columns.find(column => column.field.english_translation === "Order");
  const sortingField = sortByField?.field ?? (lexgraph_column ? lexgraph_column.field_id : null);

  return (
    <PerspectiveView
      id={id}
      className={className}
      mode={mode}
      entitiesMode={entitiesMode}
      page={page}
      limit={ROWS_PER_PAGE}
      offset={ROWS_PER_PAGE * (page - 1)}
      filter={filter}
      sortByField={sortByField}
      sortingField={sortingField}
      isEditMode={mode === "edit"}
      isCaseSens={isCaseSens}
      isRegexp={isRegexp}
      changePage={changePage}
      columns={columns}
      reRender={reRender}
      activeDndProvider={activeDndProvider}
    />
  );
};

PerspectiveViewWrapper.propTypes = {
  id: PropTypes.array.isRequired,
  className: PropTypes.string.isRequired,
  page: PropTypes.number.isRequired,
  mode: PropTypes.string.isRequired,
  entitiesMode: PropTypes.string.isRequired,
  filter: PropTypes.string,
  isCaseSens: PropTypes.bool,
  isRegexp: PropTypes.bool,
  data: PropTypes.object.isRequired,
  sortByField: PropTypes.object,
  activeDndProvider: PropTypes.bool,
  changePage: PropTypes.func
};

PerspectiveViewWrapper.defaultProps = {
  page: 1,
  filter: "",
  isCaseSens: true,
  isRegexp: false,
  sortByField: null
};

export default compose(
  graphql(queryPerspective, {
    options: { notifyOnNetworkStatusChange: true }
  }),
  branch(({ data: { loading } }) => loading, renderComponent(Placeholder))
)(PerspectiveViewWrapper);
