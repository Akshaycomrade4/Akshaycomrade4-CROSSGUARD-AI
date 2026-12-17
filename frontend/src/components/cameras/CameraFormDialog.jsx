import React, { useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/common/ui/Dialog';
import { Button } from '@/components/common/ui/Button';
import { Input, Label, Textarea } from '@/components/common/ui/Input';
import { Switch } from '@/components/common/ui/Switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/common/ui/Select';

const emptyCamera = {
  id: '',
  name: '',
  intersection: '',
  location: '',
  latitude: '',
  longitude: '',
  gpsAvailable: true,
  description: '',
  status: 'ONLINE',
};

export function CameraFormDialog({
  open,
  onOpenChange,
  initialCamera,
  onSubmit,
  isLiveBackend = false,
}) {
  const [form, setForm] = useState(emptyCamera);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const isEditing = Boolean(initialCamera);

  useEffect(() => {
    if (initialCamera) {
      const hasGps = initialCamera.gpsAvailable !== false && initialCamera.latitude != null && initialCamera.longitude != null;
      setForm({
        id: initialCamera.id || '',
        name: initialCamera.name || '',
        intersection: initialCamera.intersection || '',
        location: initialCamera.location || '',
        latitude: hasGps ? String(initialCamera.latitude ?? '') : '',
        longitude: hasGps ? String(initialCamera.longitude ?? '') : '',
        gpsAvailable: hasGps,
        description: initialCamera.description || '',
        status: initialCamera.status || 'ONLINE',
      });
    } else {
      setForm({
        ...emptyCamera,
        id: `CAM-${Math.floor(100 + Math.random() * 899)}`,
      });
    }
    setError('');
    setSubmitting(false);
  }, [initialCamera, open]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!form.id.trim() || !form.name.trim() || !form.intersection.trim()) {
      setError('Camera ID, camera name, and intersection name are required.');
      return;
    }

    let lat = null;
    let lng = null;
    if (form.gpsAvailable) {
      lat = Number(form.latitude);
      lng = Number(form.longitude);
      if (
        form.latitude === '' ||
        form.longitude === '' ||
        Number.isNaN(lat) ||
        Number.isNaN(lng) ||
        lat < -90 ||
        lat > 90 ||
        lng < -180 ||
        lng > 180
      ) {
        setError('Please enter valid numeric latitude (-90 to 90) and longitude (-180 to 180), or mark GPS as pending.');
        return;
      }
    }

    setSubmitting(true);
    try {
      await onSubmit({
        ...form,
        id: form.id.trim(),
        name: form.name.trim(),
        intersection: form.intersection.trim(),
        location: form.location.trim() || form.intersection.trim(),
        latitude: form.gpsAvailable ? lat : null,
        longitude: form.gpsAvailable ? lng : null,
        gpsAvailable: form.gpsAvailable,
        description: form.description.trim(),
      });
      onOpenChange(false);
    } catch (err) {
      setError(
        err?.response?.data?.detail ||
          err?.message ||
          'Failed to save camera record. Please verify your inputs and authentication.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {isEditing
              ? 'Edit Camera Record'
              : isLiveBackend
              ? 'Add Intersection Camera'
              : 'Add Prototype Camera'}
          </DialogTitle>
          <DialogDescription>
            {isLiveBackend
              ? 'Camera metadata and coordinates will be persisted to SQLite under your operator account.'
              : 'Backend is offline; camera record will be stored locally in browser state.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error ? (
            <div className="rounded-lg border border-red-500/35 bg-red-500/10 p-2.5 text-xs text-red-300">
              {error}
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="cam-id">Camera ID</Label>
              <Input
                id="cam-id"
                value={form.id}
                onChange={(e) => setForm((f) => ({ ...f, id: e.target.value }))}
                disabled={isEditing || submitting}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label>Status</Label>
              <Select
                value={form.status}
                onValueChange={(val) => setForm((f) => ({ ...f, status: val }))}
                disabled={submitting}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ONLINE">ONLINE</SelectItem>
                  <SelectItem value="OFFLINE">OFFLINE</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cam-name">Camera Name</Label>
            <Input
              id="cam-name"
              placeholder="e.g., Silk Board Junction North"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              disabled={submitting}
              required
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="cam-intersection">Intersection Name</Label>
              <Input
                id="cam-intersection"
                placeholder="e.g., Outer Ring Rd & Hosur Rd"
                value={form.intersection}
                onChange={(e) => setForm((f) => ({ ...f, intersection: e.target.value }))}
                disabled={submitting}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cam-location">Location / City Label</Label>
              <Input
                id="cam-location"
                placeholder="e.g., Visakhapatnam / Bengaluru"
                value={form.location}
                onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))}
                disabled={submitting}
              />
            </div>
          </div>

          <div className="space-y-3 rounded-lg border border-slate-800 bg-[#0B1220] p-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <Label className="text-xs text-slate-200">GPS Coordinates Available</Label>
                <p className="text-[11px] text-slate-400">
                  Turn off if physical GPS coordinates are not surveyed yet (marked Location Pending).
                </p>
              </div>
              <Switch
                checked={form.gpsAvailable}
                onCheckedChange={(val) => setForm((f) => ({ ...f, gpsAvailable: val }))}
                disabled={submitting}
              />
            </div>

            {form.gpsAvailable && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="cam-lat">Latitude</Label>
                  <Input
                    id="cam-lat"
                    type="number"
                    step="any"
                    placeholder="12.9716"
                    value={form.latitude}
                    onChange={(e) => setForm((f) => ({ ...f, latitude: e.target.value }))}
                    disabled={submitting}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cam-lng">Longitude</Label>
                  <Input
                    id="cam-lng"
                    type="number"
                    step="any"
                    placeholder="77.5946"
                    value={form.longitude}
                    onChange={(e) => setForm((f) => ({ ...f, longitude: e.target.value }))}
                    disabled={submitting}
                    required
                  />
                </div>
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cam-desc">Camera Description</Label>
            <Textarea
              id="cam-desc"
              placeholder="Camera mounting angle, monitored approach lanes, or notes..."
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              disabled={submitting}
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-800 pt-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Saving...' : isEditing ? 'Save Changes' : 'Add Camera'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
