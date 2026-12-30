import React, { useState } from "react";
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  List,
  ListItem,
  ListItemButton,
  ListItemText,
  Typography,
  Box,
  Chip,
  CircularProgress,
  Alert,
  Paper,
  Divider,
  IconButton,
  Stack,
} from "@mui/material";
import {
  Close as CloseIcon,
  Category as CategoryIcon,
  CalendarToday as CalendarIcon,
  Check as CheckIcon,
  ChevronRight as ChevronRightIcon,
} from "@mui/icons-material";
import { useQuery, useMutation, gql } from "@apollo/client";
import { useTranslation } from "react-i18next";
import { Item } from "../generated/graphql";

import ClassificationEditor from "./ClassificationEditor";

const RECENT_ITEMS_WITHOUT_CLASSIFICATIONS = gql`
  query RecentItemsWithoutClassifications($limit: Int) {
    recentItemsWithoutClassifications(limit: $limit) {
      id
      name
      description
      category
      updatedAt
      images
      thumbnails
      condition
      status
      language
      publishedYear
      clssfctns
    }
  }
`;

const UPDATE_ITEM_CLASSIFICATION = gql`
  mutation UpdateItemClassification($id: ID!, $classifications: [String!]) {
    updateItem(id: $id, classifications: $classifications) {
      id
      clssfctns
    }
  }
`;

interface ClassificationAssignmentProps {
  open: boolean;
  onClose: () => void;
}

interface ItemDetailDialogProps {
  open: boolean;
  item: Item | null;
  onClose: () => void;
  onClassificationUpdated: () => void;
}

const ItemDetailDialog: React.FC<ItemDetailDialogProps> = ({
  open,
  item,
  onClose,
  onClassificationUpdated,
}) => {
  const { t } = useTranslation();
  const [classifications, setClassifications] = useState<string[]>([]);
  const [initialClassifications, setInitialClassifications] = useState<string[]>(
    []
  );
  const [pendingSelection, setPendingSelection] = useState<string[]>([]);
  const [unsavedChangesOpen, setUnsavedChangesOpen] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const pendingClassification = pendingSelection.join("/");
  const hasPendingChange =
    pendingClassification.length > 0 &&
    !classifications.includes(pendingClassification);
  const isDirty =
    hasPendingChange ||
    classifications.length !== initialClassifications.length ||
    classifications.some(
      (classification, index) =>
        classification !== initialClassifications[index]
    );
  const classificationsToSave = hasPendingChange
    ? [...classifications, pendingClassification]
    : classifications;

  const [updateItemClassification, { loading: updateLoading }] = useMutation(
    UPDATE_ITEM_CLASSIFICATION,
    {
      onCompleted: () => {
        setUnsavedChangesOpen(false);
        onClassificationUpdated();
        onClose();
      },
      onError: (mutationError) => {
        setSaveError(mutationError.message);
        setUnsavedChangesOpen(false);
      },
      refetchQueries: [
        {
          query: RECENT_ITEMS_WITHOUT_CLASSIFICATIONS,
          variables: { limit: 50 },
        },
      ],
    }
  );

  // Initialize classifications when dialog opens
  React.useEffect(() => {
    if (open && item) {
      const savedClassifications = [...(item.clssfctns || [])];
      setInitialClassifications(savedClassifications);
      setClassifications(savedClassifications);
      setPendingSelection([]);
      setUnsavedChangesOpen(false);
      setSaveError(null);
    }
  }, [open, item]);

  const handleClose = () => {
    if (updateLoading) return;
    if (isDirty) {
      setUnsavedChangesOpen(true);
      return;
    }
    onClose();
  };

  // Submit classifications
  const handleSubmit = () => {
    if (!item) return;
    setSaveError(null);
    updateItemClassification({
      variables: {
        id: item.id,
        classifications: classificationsToSave,
      },
    });
  };

  if (!item) return null;

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleString(undefined, {
      year: "numeric",
      month: "long",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      maxWidth="md"
      fullWidth
      PaperProps={{
        sx: {
          minHeight: "50vh",
          maxHeight: "90vh",
          borderRadius: 3,
        },
      }}
    >
      <DialogTitle
        sx={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 2,
        }}
      >
        <Box sx={{ minWidth: 0 }}>
          <Typography
            variant="caption"
            color="primary"
            fontWeight={700}
            sx={{ textTransform: "uppercase", letterSpacing: "0.08em" }}
          >
            {t("classification.assignClassifications", "Assign Classifications")}
          </Typography>
          <Typography variant="h6" noWrap>
            {item.name}
          </Typography>
        </Box>
        <IconButton
          onClick={handleClose}
          aria-label={t("common.close", "Close")}
          color="inherit"
          disabled={updateLoading}
          sx={{ flexShrink: 0 }}
        >
          <CloseIcon />
        </IconButton>
      </DialogTitle>

      <DialogContent dividers sx={{ bgcolor: "background.default", p: 3 }}>
        {/* Item Details */}
        <Paper
          elevation={0}
          sx={{
            display: "flex",
            flexDirection: { xs: "column", sm: "row" },
            gap: 2.5,
            p: 2.5,
            mb: 2.5,
            border: 1,
            borderColor: "divider",
          }}
        >
          <Box
            sx={{
              width: { xs: "100%", sm: 170 },
              height: { xs: 180, sm: 170 },
              flexShrink: 0,
              borderRadius: 2,
              overflow: "hidden",
              bgcolor: "action.hover",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {item.thumbnails?.[0] || item.images?.[0] ? (
              <img
                src={item.thumbnails?.[0] || item.images?.[0]}
                alt={item.name}
                style={{
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                }}
              />
            ) : (
              <CategoryIcon sx={{ fontSize: 48, color: "text.disabled" }} />
            )}
          </Box>

          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography variant="subtitle1" fontWeight={700} gutterBottom>
              {t("item.description", "Description")}
            </Typography>
            <Typography
              variant="body2"
              color="text.secondary"
              sx={{
                mb: 2,
                display: "-webkit-box",
                WebkitLineClamp: 3,
                WebkitBoxOrient: "vertical",
                overflow: "hidden",
              }}
            >
              {item.description || t("common.notAvailable", "N/A")}
            </Typography>

            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75, mb: 2 }}>
              <Chip
                label={t(`item.conditions.${item.condition}`, item.condition)}
                size="small"
                variant="outlined"
              />
              <Chip
                label={t(`item.statuses.${item.status}`, item.status)}
                size="small"
                variant="outlined"
              />
              <Chip
                label={t(`languages.${item.language}`, item.language)}
                size="small"
                variant="outlined"
              />
              {item.publishedYear && (
                <Chip
                  label={item.publishedYear}
                  size="small"
                  variant="outlined"
                />
              )}
            </Box>

            <Divider sx={{ mb: 1.5 }} />
            <Stack direction="row" spacing={2} flexWrap="wrap" useFlexGap>
              <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
                <CategoryIcon sx={{ fontSize: 17, color: "text.secondary" }} />
                {item.category && item.category.length > 0 ? (
                  <Typography variant="caption" fontWeight={600}>
                    {item.category.join(" · ")}
                  </Typography>
                ) : (
                  <Typography variant="caption" color="text.secondary">
                    {t("common.noCategory", "No category")}
                  </Typography>
                )}
              </Box>
              <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
                <CalendarIcon sx={{ fontSize: 17, color: "text.secondary" }} />
                <Typography variant="caption" color="text.secondary">
                  {t("item.updated", "Updated")}: {formatDate(item.updatedAt)}
                </Typography>
              </Box>
            </Stack>
          </Box>
        </Paper>

        {saveError && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {t("common.error", "Error: {{message}}", { message: saveError })}
          </Alert>
        )}
        <ClassificationEditor
          classifications={classifications}
          onChange={setClassifications}
          showAddCategoryButton={true}
          onPendingSelectionChange={setPendingSelection}
        />
      </DialogContent>

      <DialogActions
        sx={{
          px: 3,
          py: 1.5,
          borderTop: 1,
          borderColor: "divider",
          bgcolor: "background.paper",
          flexWrap: "wrap",
        }}
      >
        <Box sx={{ mr: "auto", minWidth: 0, display: { xs: "none", sm: "block" } }}>
          {isDirty ? (
            <Chip
              size="small"
              color="warning"
              label={t("classification.unsavedChanges", "Unsaved changes")}
              variant="outlined"
            />
          ) : (
            <Typography variant="caption" color="text.secondary">
              {t(
                "classification.noPendingChanges",
                "No changes to save"
              )}
            </Typography>
          )}
        </Box>
        <Button onClick={handleClose} color="inherit" disabled={updateLoading}>
          {t("common.cancel", "Cancel")}
        </Button>
        <Button
          variant="contained"
          startIcon={
            updateLoading ? <CircularProgress size={20} /> : <CheckIcon />
          }
          onClick={handleSubmit}
          disabled={updateLoading || !isDirty}
        >
          {updateLoading
            ? t("common.saving", "Saving...")
            : t("classification.saveClassifications", "Save Classifications")}
        </Button>
      </DialogActions>

      <Dialog
        open={unsavedChangesOpen}
        onClose={() => {
          if (!updateLoading) setUnsavedChangesOpen(false);
        }}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>
          {t(
            "classification.unsavedChangesTitle",
            "Unsaved classification changes"
          )}
        </DialogTitle>
        <DialogContent>
          <Typography>
            {t(
              "classification.unsavedChangesMessage",
              "Save your changes before leaving, or discard them. Your current selection will be included if you save."
            )}
          </Typography>
        </DialogContent>
        <DialogActions sx={{ flexWrap: "wrap", gap: 0.5 }}>
          <Button
            onClick={() => setUnsavedChangesOpen(false)}
            disabled={updateLoading}
          >
            {t("classification.keepEditing", "Keep editing")}
          </Button>
          <Button
            color="error"
            onClick={() => {
              setUnsavedChangesOpen(false);
              onClose();
            }}
            disabled={updateLoading}
          >
            {t("classification.discardChanges", "Discard changes")}
          </Button>
          <Button
            variant="contained"
            onClick={handleSubmit}
            disabled={updateLoading}
            startIcon={
              updateLoading ? <CircularProgress size={20} /> : <CheckIcon />
            }
          >
            {t("common.save", "Save")}
          </Button>
        </DialogActions>
      </Dialog>
    </Dialog>
  );
};

const ClassificationAssignment: React.FC<ClassificationAssignmentProps> = ({
  open,
  onClose,
}) => {
  const { t } = useTranslation();
  const [selectedItem, setSelectedItem] = useState<Item | null>(null);
  const [itemDetailOpen, setItemDetailOpen] = useState(false);

  const { data, loading, error, refetch } = useQuery<{
    recentItemsWithoutClassifications: Item[];
  }>(RECENT_ITEMS_WITHOUT_CLASSIFICATIONS, {
    variables: { limit: 50 },
    skip: !open,
  });

  const handleItemClick = (item: Item) => {
    setSelectedItem(item);
    setItemDetailOpen(true);
  };

  const handleItemDetailClose = () => {
    setItemDetailOpen(false);
    setSelectedItem(null);
  };

  const handleClassificationUpdated = () => {
    refetch();
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  };

  return (
    <>
      <Dialog
        open={open}
        onClose={onClose}
        maxWidth="md"
        fullWidth
        PaperProps={{
          sx: { height: "80vh", borderRadius: 3 },
        }}
      >
        <DialogTitle
          sx={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <Typography variant="h6">
            {t(
              "classification.recentItemsWithoutClassifications",
              "Items Without Classifications"
            )}
          </Typography>
          <IconButton
            onClick={onClose}
            aria-label={t("common.close", "Close")}
            color="inherit"
          >
            <CloseIcon />
          </IconButton>
        </DialogTitle>

        <DialogContent dividers sx={{ bgcolor: "background.default" }}>
          {/* Loading State */}
          {loading && (
            <Box
              sx={{
                display: "flex",
                justifyContent: "center",
                alignItems: "center",
                minHeight: "200px",
              }}
            >
              <CircularProgress />
            </Box>
          )}

          {/* Error State */}
          {error && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {t("common.errorLoading", "Error loading data")}: {error.message}
            </Alert>
          )}

          {/* Items List */}
          {!loading && !error && (
            <>
              {data?.recentItemsWithoutClassifications.length === 0 ? (
                <Alert severity="success">
                  {t(
                    "classification.noItemsFound",
                    "All items have been classified! Great job!"
                  )}
                </Alert>
              ) : (
                <List disablePadding>
                  {data?.recentItemsWithoutClassifications.map((item) => (
                    <ListItem key={item.id} disablePadding sx={{ mb: 1 }}>
                      <ListItemButton
                        onClick={() => handleItemClick(item)}
                        sx={{
                          border: 1,
                          borderColor: "divider",
                          borderRadius: 2,
                          bgcolor: "background.paper",
                          py: 1.5,
                          "&:hover": {
                            backgroundColor: "action.hover",
                            borderColor: "primary.main",
                          },
                        }}
                      >
                        {/* Thumbnail */}
                        {(item.thumbnails?.[0] || item.images?.[0]) && (
                          <Box
                            sx={{
                              width: 60,
                              height: 60,
                              mr: 2,
                              flexShrink: 0,
                              borderRadius: 1.5,
                              overflow: "hidden",
                              bgcolor: "action.hover",
                            }}
                          >
                            <img
                              src={item.thumbnails?.[0] || item.images?.[0]}
                              alt={item.name}
                              style={{
                                width: "100%",
                                height: "100%",
                                objectFit: "cover",
                                borderRadius: "4px",
                              }}
                            />
                          </Box>
                        )}

                        {/* Item Info */}
                        <ListItemText
                          primary={
                            <Typography variant="subtitle1" fontWeight="medium">
                              {item.name}
                            </Typography>
                          }
                          secondary={
                            <Box sx={{ mt: 0.5 }}>
                              {/* Categories */}
                              <Box
                                sx={{
                                  display: "flex",
                                  flexWrap: "wrap",
                                  alignItems: "center",
                                  gap: 0.5,
                                  mb: 0.5,
                                }}
                              >
                                <CategoryIcon
                                  sx={{
                                    fontSize: 16,
                                    color: "text.secondary",
                                    mr: 0.25,
                                  }}
                                />
                                {item.category && item.category.length > 0 ? (
                                  item.category.map((cat, index) => (
                                    <Chip
                                      key={index}
                                      label={cat}
                                      size="small"
                                      sx={{ height: 20, fontSize: "0.7rem" }}
                                    />
                                  ))
                                ) : (
                                  <Typography
                                    variant="caption"
                                    color="text.secondary"
                                  >
                                    {t("common.noCategory", "No category")}
                                  </Typography>
                                )}
                              </Box>

                              {/* Last Updated */}
                              <Typography
                                variant="caption"
                                color="text.secondary"
                                sx={{ display: "flex", alignItems: "center" }}
                              >
                                <CalendarIcon sx={{ fontSize: 14, mr: 0.5 }} />
                                {t("item.updated", "Updated")}:{" "}
                                {formatDate(item.updatedAt)}
                              </Typography>
                            </Box>
                          }
                          sx={{ mr: 1 }}
                        />
                        <ChevronRightIcon
                          sx={{ color: "text.disabled", flexShrink: 0 }}
                        />
                      </ListItemButton>
                    </ListItem>
                  ))}
                </List>
              )}

              {/* Item Count */}
              {data && data.recentItemsWithoutClassifications.length > 0 && (
                <Typography
                  variant="caption"
                  color="text.secondary"
                  sx={{ display: "block", mt: 2, textAlign: "center" }}
                >
                  {t("classification.itemCount", "Showing {{count}} item(s)", {
                    count: data.recentItemsWithoutClassifications.length,
                  })}
                </Typography>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Item Detail Dialog */}
      <ItemDetailDialog
        open={itemDetailOpen}
        item={selectedItem}
        onClose={handleItemDetailClose}
        onClassificationUpdated={handleClassificationUpdated}
      />
    </>
  );
};

export default ClassificationAssignment;
