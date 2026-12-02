import React, { useEffect, useRef, useState } from "react";
import { gql, useLazyQuery } from "@apollo/client";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import {
  CheckCircle as CheckCircleIcon,
  ErrorOutline as ErrorOutlineIcon,
} from "@mui/icons-material";
import { MapContainer, TileLayer, CircleMarker, Popup } from "react-leaflet";
import "leaflet/dist/leaflet.css";

const GEOCODE_ADDRESS = gql`
  query GeocodeAddressLocation($address: String!) {
    geocodeAddress(address: $address) {
      latitude
      longitude
    }
  }
`;

export interface ResolvedAddressLocation {
  address: string;
  latitude: number;
  longitude: number;
}

export interface AddressLocationValidationState {
  isDirty: boolean;
  isResolving: boolean;
  isResolved: boolean;
  hasError: boolean;
}

interface AddressLocationFieldProps {
  value: string;
  onChange: (value: string) => void;
  initialValue?: string;
  label: string;
  placeholder?: string;
  helperText: string;
  notFoundMessage: string;
  geocodeErrorMessage: string;
  required?: boolean;
  disabled?: boolean;
  resolveOnBlur?: boolean;
  resolveButtonLabel?: string;
  resolvedTitle?: string;
  confirmationHelp?: string;
  confirmButtonLabel?: string;
  confirmErrorMessage?: string;
  mapHeight?: number | string;
  onConfirm?: (location: ResolvedAddressLocation) => void | Promise<void>;
  onValidationChange?: (state: AddressLocationValidationState) => void;
}

const AddressLocationField: React.FC<AddressLocationFieldProps> = ({
  value,
  onChange,
  initialValue = "",
  label,
  placeholder,
  helperText,
  notFoundMessage,
  geocodeErrorMessage,
  required = false,
  disabled = false,
  resolveOnBlur = false,
  resolveButtonLabel,
  resolvedTitle,
  confirmationHelp,
  confirmButtonLabel,
  confirmErrorMessage,
  mapHeight = 240,
  onConfirm,
  onValidationChange,
}) => {
  const [resolvedLocation, setResolvedLocation] =
    useState<ResolvedAddressLocation | null>(null);
  const [isResolving, setIsResolving] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const requestNumber = useRef(0);
  const previousValue = useRef(value);
  const isDirty = value.trim() !== initialValue.trim();

  const [geocodeAddress] = useLazyQuery(GEOCODE_ADDRESS, {
    fetchPolicy: "network-only",
  });

  useEffect(() => {
    if (value !== previousValue.current) {
      requestNumber.current += 1;
      previousValue.current = value;
      setResolvedLocation(null);
      setErrorMessage(null);
      setIsResolving(false);
      setIsConfirming(false);
    }
  }, [value]);

  useEffect(() => {
    onValidationChange?.({
      isDirty,
      isResolving,
      isResolved: Boolean(resolvedLocation),
      hasError: Boolean(errorMessage),
    });
  }, [errorMessage, isDirty, isResolving, onValidationChange, resolvedLocation]);

  const handleChange = (nextValue: string) => {
    requestNumber.current += 1;
    setResolvedLocation(null);
    setErrorMessage(null);
    setIsResolving(false);
    onChange(nextValue);
  };

  const resolveAddress = async () => {
    const address = value.trim();
    if (!address || isResolving || disabled) return;

    const currentRequest = requestNumber.current + 1;
    requestNumber.current = currentRequest;
    setIsResolving(true);
    setResolvedLocation(null);
    setErrorMessage(null);

    try {
      const { data } = await geocodeAddress({ variables: { address } });
      if (currentRequest !== requestNumber.current) return;

      const place = data?.geocodeAddress;
      if (
        !place ||
        !Number.isFinite(place.latitude) ||
        !Number.isFinite(place.longitude)
      ) {
        setErrorMessage(notFoundMessage);
        return;
      }

      setResolvedLocation({
        address,
        latitude: place.latitude,
        longitude: place.longitude,
      });
    } catch (error) {
      if (currentRequest !== requestNumber.current) return;
      console.error("Failed to resolve address:", error);
      setErrorMessage(geocodeErrorMessage);
    } finally {
      if (currentRequest === requestNumber.current) {
        setIsResolving(false);
      }
    }
  };

  const handleConfirm = async () => {
    if (!resolvedLocation || !onConfirm || isConfirming) return;
    setIsConfirming(true);
    setErrorMessage(null);
    try {
      await onConfirm(resolvedLocation);
    } catch (error) {
      console.error("Failed to confirm address:", error);
      setErrorMessage(confirmErrorMessage || geocodeErrorMessage);
    } finally {
      setIsConfirming(false);
    }
  };

  const fieldDisabled = disabled || isResolving || isConfirming;

  return (
    <Box>
      <Box sx={{ display: "flex", gap: 1, alignItems: "flex-start" }}>
        <TextField
          fullWidth
          size="small"
          label={label}
          placeholder={placeholder}
          value={value}
          onChange={(event) => handleChange(event.target.value)}
          onBlur={() => {
            if (resolveOnBlur && isDirty) void resolveAddress();
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void resolveAddress();
            }
          }}
          disabled={fieldDisabled}
          required={required}
          error={Boolean(errorMessage)}
          helperText={errorMessage || helperText}
          InputProps={{
            endAdornment: isResolving ? (
              <CircularProgress size={18} sx={{ mr: 1 }} />
            ) : errorMessage ? (
              <Tooltip title={errorMessage}>
                <ErrorOutlineIcon color="error" fontSize="small" />
              </Tooltip>
            ) : resolvedLocation ? (
              <Tooltip title={resolvedLocation.address}>
                <CheckCircleIcon color="success" fontSize="small" />
              </Tooltip>
            ) : null,
          }}
        />
        {resolveButtonLabel && (
          <Button
            variant="outlined"
            onClick={() => void resolveAddress()}
            disabled={!value.trim() || fieldDisabled}
            sx={{ flexShrink: 0, height: 40 }}
          >
            {isResolving ? <CircularProgress size={18} /> : resolveButtonLabel}
          </Button>
        )}
      </Box>

      {isResolving && (
        <Box sx={{ display: "flex", alignItems: "center", mt: 1 }}>
          <CircularProgress size={16} sx={{ mr: 1 }} />
          <Typography variant="body2" color="text.secondary">
            {helperText}
          </Typography>
        </Box>
      )}

      {resolvedLocation && (
        <Box sx={{ mt: 2 }}>
          {resolvedTitle && (
            <Typography variant="body2" sx={{ mb: 1, fontWeight: 600 }}>
              {resolvedTitle}
            </Typography>
          )}
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
            {resolvedLocation.address}
          </Typography>
          <Box
            sx={{
              height: mapHeight,
              overflow: "hidden",
              borderRadius: 1,
              border: "1px solid",
              borderColor: "divider",
            }}
          >
            <MapContainer
              key={`${resolvedLocation.latitude}-${resolvedLocation.longitude}`}
              center={[resolvedLocation.latitude, resolvedLocation.longitude]}
              zoom={16}
              style={{ height: "100%", width: "100%" }}
            >
              <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              />
              <CircleMarker
                center={[resolvedLocation.latitude, resolvedLocation.longitude]}
                radius={9}
                pathOptions={{
                  color: "#fff",
                  weight: 3,
                  fillColor: "#1976d2",
                  fillOpacity: 1,
                }}
              >
                <Popup>{resolvedLocation.address}</Popup>
              </CircleMarker>
            </MapContainer>
          </Box>

          {onConfirm && (
            <>
              {confirmationHelp && (
                <Alert severity="info" sx={{ mt: 1.5 }}>
                  {confirmationHelp}
                </Alert>
              )}
              <Box sx={{ display: "flex", justifyContent: "flex-end", mt: 1.5 }}>
                <Button
                  variant="contained"
                  onClick={() => void handleConfirm()}
                  disabled={isConfirming}
                >
                  {isConfirming ? (
                    <CircularProgress size={18} color="inherit" />
                  ) : (
                    confirmButtonLabel
                  )}
                </Button>
              </Box>
            </>
          )}
        </Box>
      )}
    </Box>
  );
};

export default AddressLocationField;
