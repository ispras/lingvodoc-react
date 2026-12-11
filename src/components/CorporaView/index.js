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

const DEFAULT_ROWS_PER_PAGE = 20;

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

/*
 * update_entity_content replaces the entity with a new one, so we request the resulting entity
 * to put it into the cache ourselves instead of refetching the whole page from the server.
 * The selection must match the entity fields of 'queryLexicalEntries'.
 */
const updateLexgraphMutation = gql`
  mutation updateLexgraph($id: LingvodocID!, $lexgraph_before: String!, $lexgraph_after: String!) {
    update_entity_content(id: $id, lexgraph_before: $lexgraph_before, lexgraph_after: $lexgraph_after) {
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
          markups
        }
        is_subject_for_parsing
      }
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
          markups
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

    /* Current drag-and-drop order, updated synchronously (unlike 'this.state.cards', which is only
       updated when React commits the render). The drop handler needs the order at the exact moment
       of the drop, including the very last hover move. */
    this.cards_order = null;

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
      pageSize,
      onPageSizeChanged,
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
          /* Fetch the last entry from the previous page to get its marker. 'createdEntries' is not
             cleared here: created entries are prepended to every page and excluded from its regular
             listing, so clearing it would shift the previous page's window by their number. */
          const prevPageQuery = await client.query({
            query: queryLexicalEntries,
            variables: {
              ...query_args,
              offset: offset - limit
            }
          });

          const prevPageEntries = prevPageQuery.data.perspective.perspective_page.lexical_entries;

          /* Skip created entries to get the real last entry of the previous page. */
          const prevPageRegularEntries = prevPageEntries.filter(
            entry => !Object.prototype.hasOwnProperty.call(created_id_str_set, id2str(entry.id))
          );

          if (prevPageRegularEntries.length > 0) {
            const lastEntryPrevPage = prevPageRegularEntries[prevPageRegularEntries.length - 1];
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

    /* After a local change (entity substitution or reordering) we update the cached current page
     * ourselves, so the table re-renders from the cache without a server round-trip.
     * 'order' is the list of entries in the order the user sees after drag-and-drop. */
    const updateCachedPage = ({ lexical_entry_id, old_entity, new_entity, order }) => {
      if (!new_entity) {
        return;
      }

      const order_index = new Map((order || []).map((entry, index) => [id2str(entry.id), index]));

      client.cache.updateQuery({ query: queryLexicalEntries, variables: query_args }, data => {
        const page = data?.perspective?.perspective_page;
        const lexical_entries = page?.lexical_entries;

        if (!lexical_entries) {
          return data;
        }

        let changed = false;

        const updated_entries = lexical_entries.map(lexical_entry => {
          if (!isEqual(lexical_entry.id, lexical_entry_id)) {
            return lexical_entry;
          }

          let entities;

          if (old_entity) {
            if (!lexical_entry.entities.some(entity => isEqual(entity.id, old_entity.id))) {
              return lexical_entry;
            }

            entities = lexical_entry.entities.map(entity =>
              isEqual(entity.id, old_entity.id) ? new_entity : entity
            );
          } else {
            if (lexical_entry.entities.some(entity => isEqual(entity.id, new_entity.id))) {
              return lexical_entry;
            }

            entities = [...lexical_entry.entities, new_entity];
          }

          changed = true;

          return { ...lexical_entry, entities };
        });

        const ordered_entries = order_index.size
          ? updated_entries
              .map((lexical_entry, index) => ({ lexical_entry, index }))
              .sort((a, b) => {
                const a_index = order_index.has(id2str(a.lexical_entry.id))
                  ? order_index.get(id2str(a.lexical_entry.id))
                  : Infinity;
                const b_index = order_index.has(id2str(b.lexical_entry.id))
                  ? order_index.get(id2str(b.lexical_entry.id))
                  : Infinity;

                return a_index - b_index || a.index - b.index;
              })
              .map(({ lexical_entry }) => lexical_entry)
          : updated_entries;

        if (!changed && ordered_entries === updated_entries) {
          return data;
        }

        return {
          ...data,
          perspective: {
            ...data.perspective,
            perspective_page: { ...page, lexical_entries: ordered_entries }
          }
        };
      });
    };

    const dragAndDropEntries = async lexentry_id_source => {
      /* The order the user sees right now; it is put into the cache once the mutation succeeds. */

      const dropped_order = this.cards_order;

      const finish_move = () => {
        this.cards_order = null;

        this.setState({
          cards: []
        });
      };

      /* No reordering happened: the drag ended without crossing the middle of another row. */

      if (!lexentry_id_source || !dropped_order || !dropped_order.length) {
        finish_move();

        return;
      }

      /* Neighbors are taken from the order at the moment of the drop, not from a stale closure. */

      const dragged_index = dropped_order.findIndex(entry => isEqual(entry.id, lexentry_id_source));

      if (dragged_index === -1) {
        finish_move();

        return;
      }

      const lexentry_id_before = dragged_index > 0 ? dropped_order[dragged_index - 1].id : null;
      const lexentry_id_after = dragged_index < dropped_order.length - 1 ? dropped_order[dragged_index + 1].id : null;

      /* Need at least one of preceeding/succeeding entries. */

      if (!lexentry_id_before && !lexentry_id_after) {
        finish_move();

        return;
      }

      /* Will need a valid ordering field. */

      if (!lexgraph_field_id) {
        window.logger.err(`Invalid ordering field id ${lexgraph_field_id}.`);

        finish_move();

        return;
      }

      const entity = get_lexgraph_entity(lexentry_id_source);

      let lexgraph_before = get_lexgraph_marker(lexentry_id_before);
      let lexgraph_after = get_lexgraph_marker(lexentry_id_after);

      /* In case we somehow are drag-and-dropping between two entries without ordering markers. */

      const current_lexgraph_min = lexgraph_min();

      if (!current_lexgraph_min && current_lexgraph_min !== "") {
        window.logger.err(`Invalid minimal ordering marker "${current_lexgraph_min}".`);

        finish_move();

        return;
      }

      /* Only clamp lexgraph_after when there is an actual next entry — if moving to last position,
         lexgraph_after stays empty to signal "after everything". */
      if (lexentry_id_after && lexgraph_after < current_lexgraph_min) lexgraph_after = current_lexgraph_min;

      /* Dropped at the first position of the current page: bound the new marker by the last entry
         of the previous page, otherwise the backend generates an unbounded marker and the entry
         jumps somewhere into the middle of the previous page. */
      if (!lexentry_id_before && offset > 0) {
        try {
          const prevPageQuery = await client.query({
            query: queryLexicalEntries,
            variables: {
              ...query_args,
              offset: offset - 1,
              limit: 1
            }
          });

          const prevPageEntries = prevPageQuery.data?.perspective?.perspective_page?.lexical_entries;

          /* Created entries are prepended to every page, skip them to get the previous regular entry. */
          const prevPageEntry = (prevPageEntries || []).find(
            entry => !Object.prototype.hasOwnProperty.call(created_id_str_set, id2str(entry.id))
          );

          if (prevPageEntry) {
            const prevPageLexgraphEntity = prevPageEntry.entities.find(
              e => isEqual(e.field_id, lexgraph_field_id)
            );

            if (prevPageLexgraphEntity && prevPageLexgraphEntity.content) {
              lexgraph_before = prevPageLexgraphEntity.content;
            }
          }
        } catch (err) {
          window.logger.err(`Error fetching previous page for marker calculation: ${err}`);
        }
      }

      /* Dropped at the last position of the current page: bound the new marker by the first entry
         of the next page, otherwise the backend generates an unbounded marker and the entry jumps
         to the end of the whole document instead of the end of the current page. */
      if (!lexentry_id_after) {
        try {
          /* 'createdEntries' is intentionally the same as for the current page: clearing it would
             re-include created entries into the regular listing and shift the next page's window,
             so the "first entry of the next page" could turn out to be the last entry of this page
             (leading to 'marker before >= marker after' on the server). */
          const nextPageQuery = await client.query({
            query: queryLexicalEntries,
            variables: {
              ...query_args,
              offset: offset + limit,
              limit: 1
            }
          });

          const nextPageEntries = nextPageQuery.data?.perspective?.perspective_page?.lexical_entries;

          /* Created entries are prepended to every page, skip them to get the real next entry. */
          const nextPageEntry = (nextPageEntries || []).find(
            entry => !Object.prototype.hasOwnProperty.call(created_id_str_set, id2str(entry.id))
          );

          if (nextPageEntry) {
            const nextPageLexgraphEntity = nextPageEntry.entities.find(
              e => isEqual(e.field_id, lexgraph_field_id)
            );

            if (nextPageLexgraphEntity && nextPageLexgraphEntity.content) {
              lexgraph_after = nextPageLexgraphEntity.content;
            }
          }
        } catch (err) {
          window.logger.err(`Error fetching next page for marker calculation: ${err}`);
        }
      }

      /* A prepended created entry can have a marker inconsistent with the regular ordering (it is
         shown at the top regardless of its marker), so the bounds above may get inverted. Fall back
         to the first regular entry of the page as the upper bound to keep the bounds valid. */
      if (lexgraph_before && lexgraph_after && lexgraph_before >= lexgraph_after) {
        const first_regular_entry = lexicalEntries.find(
          entry => !Object.prototype.hasOwnProperty.call(created_id_str_set, id2str(entry.id))
        );

        const first_regular_marker = first_regular_entry ? get_lexgraph_marker(first_regular_entry.id) : "";

        if (first_regular_marker && lexgraph_before < first_regular_marker) {
          lexgraph_after = first_regular_marker;
        }
      }

      /* If for some reason the entry being moved does not have an ordering marker, we create one. */

      if (!entity) {
        /* 'create_entity' accepts only the upper bound, so the marker it creates is not necessarily
           between the actual neighbors (e.g. when moving to the first position of a page it can
           land in the middle of the previous page). Reposition it with both bounds afterwards. */
        createEntity({
          variables: {
            parent_id: lexentry_id_source,
            field_id: lexgraph_field_id,
            lexgraph_after
          }
        }).then(
          ({ data: mutation_data }) => {
            const created_entity = mutation_data?.create_entity?.entity;

            if (!created_entity) {
              finish_move();

              return;
            }

            /* No neighbors with ordering markers: there is nothing to reposition against. */
            if (!lexgraph_before && !lexgraph_after) {
              updateCachedPage({
                lexical_entry_id: lexentry_id_source,
                old_entity: null,
                new_entity: created_entity,
                order: dropped_order
              });

              finish_move();

              return;
            }

            updateLexgraph({
              variables: {
                id: created_entity.id,
                lexgraph_before,
                lexgraph_after
              }
            }).then(
              ({ data: update_data }) => {
                /* The updated entity replaces the created one; put it into the cached page ourselves. */
                updateCachedPage({
                  lexical_entry_id: lexentry_id_source,
                  old_entity: null,
                  new_entity: update_data?.update_entity_content?.entity || created_entity,
                  order: dropped_order
                });

                finish_move();
              },
              error => {
                window.logger.err(`Error updating ordering marker: ${error}`);

                finish_move();
              }
            );
          },
          error => {
            window.logger.err(`Error creating ordering marker: ${error}`);

            finish_move();
          }
        );

        return;
      }

      /* Without at least one bound the backend would clear the marker, so there is nothing to
         update the position against. */

      if (!lexgraph_before && !lexgraph_after) {
        window.logger.err("No ordering markers around the drop position.");

        finish_move();

        return;
      }

      /* Standard lexical entry ordering move. 'update_entity_content' replaces the ordering entity,
         and we put the returned entity and the new order into the cached page ourselves. */

      updateLexgraph({
        variables: {
          id: entity.id,
          lexgraph_before,
          lexgraph_after
        }
      }).then(
        ({ data: mutation_data }) => {
          updateCachedPage({
            lexical_entry_id: lexentry_id_source,
            old_entity: entity,
            new_entity: mutation_data?.update_entity_content?.entity,
            order: dropped_order
          });

          finish_move();
        },
        error => {
          window.logger.err(`Error updating ordering marker: ${error}`);

          finish_move();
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
      /* 'this.cards_order' is the order from the previous hover move; using it as the base keeps
         the position correct even when React has not committed the previous state update yet. */
      const base = this.cards_order || prevCards;

      /* update() applies splices sequentially: removal at dragIndex shifts the tail left,
         and inserting at the original hoverIndex lands the item right after the hovered row. */
      const cards = update(base, {
        $splice: [
          [dragIndex, 1],
          [hoverIndex, 0, base[dragIndex]]
        ]
      });

      this.cards_order = cards;

      this.setState({ cards, move: true });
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
          pageSize={pageSize}
          totalItems={entriesTotal}
          showTotal
          onPageSizeChanged={onPageSizeChanged}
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
  pageSize: PropTypes.number,
  onPageSizeChanged: PropTypes.func,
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
       * (positions and markers on following pages change), so we always fetch the page from the server
       * when it is opened (on mount and on page/filter/sort change).
       *
       * 'nextFetchPolicy: "cache-first"' is essential: with a plain 'network-only' any write to the
       * cache that affects this page (editing an entity, drag-and-drop, publishing) makes Apollo
       * re-fetch the whole page from the server. With 'cache-first' after the initial fetch such
       * changes only re-render the table from the cache, and an explicit data.refetch() still goes
       * to the server. */
      fetchPolicy: "network-only",
      nextFetchPolicy: "cache-first",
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
  /* Number of entries per page is editable in the pagination block, see the 'Pagination' component. */
  const [pageSize, setPageSize] = useState(DEFAULT_ROWS_PER_PAGE);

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
      limit={pageSize}
      offset={pageSize * (page - 1)}
      pageSize={pageSize}
      onPageSizeChanged={setPageSize}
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
