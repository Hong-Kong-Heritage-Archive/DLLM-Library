// src/utils/SearchBar.tsx
import React, { useState, useRef, useEffect, useCallback } from "react";
import { TextField, Box, CircularProgress, Alert } from "@mui/material";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { useOutletContext } from "react-router-dom";
import { User } from "../generated/graphql";
import { semanticTokens } from "../styles/semanticTokens";
import {
  ItemContentRatingMeta,
  shouldHideItemFromSearch,
} from "./contentRating";

interface SearchBarProps {
  loading?: boolean;
  error?: Error | null;
}

interface OutletContext {
  user?: User;
}

interface ItemIndexCache {
  lastBuildTime?: string;
  index?: Record<string, string[]>;
  itemMeta?: Record<string, ItemContentRatingMeta>;
}

const TitleCacheKey = "itemIndexJsonUrl";

function containsChinese(str: string): boolean {
  const chineseRegex = /\p{Script=Han}/u;
  return chineseRegex.test(str);
}

const SearchBar: React.FC<SearchBarProps> = ({
  loading = false,
  error = null,
}) => {
  const { t } = useTranslation();
  const searchRef = useRef<HTMLDivElement>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<Record<string, string[]>>(
    {},
  );
  const [showSearchHints, setShowSearchHints] = useState(false);
  const navigate = useNavigate();
  const { user } = useOutletContext<OutletContext>();

  const handleSearchChange = useCallback(
    (value: string) => {
      setSearchQuery(value);
      let filtered: string[] = [];
      let itemsMap: Record<string, string[]> = {};
      let itemMeta: Record<string, ItemContentRatingMeta> | undefined;
      const trimmed = value.trim();
      // either start to search when the user types more than 2 characters or
      // value with chinese characters
      if (trimmed.length > 2 || containsChinese(trimmed)) {
        // Get items from localStorage
        const cachedItems = localStorage.getItem(TitleCacheKey);
        if (cachedItems) {
          try {
            const parsed = JSON.parse(cachedItems) as ItemIndexCache;
            itemsMap = parsed.index || {};
            itemMeta = parsed.itemMeta;
            const keys = Object.keys(itemsMap);
            if (keys.length > 0) {
              filtered = keys.filter((key) => {
                return (
                  key.toLowerCase().includes(trimmed.toLowerCase()) ||
                  key.includes(trimmed)
                );
              });
            }
          } catch (parseError) {
            console.error("Error parsing items from localStorage:", parseError);
            setSearchResults({});
          }
        }
      }

      if (filtered.length > 0) {
        const results: Record<string, string[]> = {};
        // Legacy indexes have no itemMeta — skip rating filter so Category I
        // accounts are not fail-closed to DEFAULT_CONTENT_RATING (3).
        const hasItemMeta =
          !!itemMeta && Object.keys(itemMeta).length > 0;
        const viewer = user
          ? {
              id: user.id,
              role: user.role,
              visibleContentRating: user.visibleContentRating,
            }
          : null;

        for (const result of filtered) {
          const ids = itemsMap[result] || [];
          const visibleIds = hasItemMeta
            ? ids.filter(
                (itemId) =>
                  !shouldHideItemFromSearch(itemMeta?.[itemId], viewer),
              )
            : ids;
          if (visibleIds.length > 0) {
            results[result] = visibleIds;
          }
        }
        setSearchResults(results);
        setShowSearchHints(Object.keys(results).length > 0);
      } else {
        setSearchResults({});
        setShowSearchHints(false);
      }
    },
    [user?.id, user?.role, user?.visibleContentRating],
  );

  // Close search hints when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        searchRef.current &&
        !searchRef.current.contains(event.target as Node)
      ) {
        // Handle click outside logic here if needed
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  // Re-apply hidden rating filter when the signed-in account rating changes.
  useEffect(() => {
    if (searchQuery.trim().length > 0) {
      handleSearchChange(searchQuery);
    }
    // Typing already calls handleSearchChange; only re-run when viewer rating identity changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, user?.role, user?.visibleContentRating]);

  // Handle search result selection
  const handleSelectSearchResult = (title: string, itemsId: string[]) => {
    setSearchQuery(title);
    setShowSearchHints(false);
    // Navigate to item details or search results page
    navigate(`/item/${itemsId[0]}`);
  };

  return (
    <Box ref={searchRef} sx={{ width: "100%", position: "relative" }}>
      <TextField
        fullWidth
        variant="outlined"
        placeholder={t("home.searchPlaceholder", "Search items by title...")}
        value={searchQuery}
        onChange={(e) => handleSearchChange(e.target.value)}
        sx={{ mb: 1 }}
      />

      {loading && (
        <Box
          sx={{
            position: "absolute",
            width: "100%",
            bgcolor: "background.paper",
            border: `1px solid ${semanticTokens.color.borderDefault}`,
            borderRadius: 1,
            zIndex: 1000,
            mt: 0.5,
            p: 2,
            display: "flex",
            justifyContent: "center",
          }}
        >
          <CircularProgress size={20} />
        </Box>
      )}

      {error && (
        <Box
          sx={{
            position: "absolute",
            width: "100%",
            bgcolor: "background.paper",
            border: `1px solid ${semanticTokens.color.borderDefault}`,
            borderRadius: 1,
            zIndex: 1000,
            mt: 0.5,
          }}
        >
          <Alert severity="error" sx={{ width: "100%" }}>
            {t("home.searchError", "Search error occurred")}
          </Alert>
        </Box>
      )}

      {showSearchHints && Object.keys(searchResults).length > 0 && (
        <Box
          sx={{
            position: "absolute",
            width: "100%",
            bgcolor: "background.paper",
            border: `1px solid ${semanticTokens.color.borderDefault}`,
            borderRadius: 1,
            zIndex: 1000,
            mt: 0.5,
          }}
        >
          {Object.keys(searchResults).map((key, index) => (
            <Box
              key={index}
              sx={{
                p: 1,
                cursor: "pointer",
                "&:hover": { bgcolor: "action.hover" },
              }}
              onClick={() => handleSelectSearchResult(key, searchResults[key])}
            >
              {key}
            </Box>
          ))}
        </Box>
      )}
    </Box>
  );
};

export default SearchBar;
