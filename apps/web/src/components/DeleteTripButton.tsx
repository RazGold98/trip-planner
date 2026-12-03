import { useState } from 'react';
import { ApiError } from '../api/request';
import { deleteTrip } from '../api/trips';
import { useAuth } from '../auth/useAuth';
import { formatErrorMessage } from '../utils/errors';
import { TrashIcon } from './icons/Icons';
import './DeleteTripButton.css';

type Props = {
  tripId: string;
  /** Called after the trip is gone (also when it was already deleted elsewhere). */
  onDeleted: () => void;
};

/** "מחק טיול" with an inline confirm step. */
export function DeleteTripButton({ tripId, onDeleted }: Props) {
  const { token, logout } = useAuth();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleConfirm() {
    if (!token) return;
    setDeleting(true);
    setError(null);
    try {
      await deleteTrip(token, tripId);
      onDeleted();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        logout();
        return;
      }
      if (err instanceof ApiError && err.status === 404) {
        // Already deleted (e.g. in another tab): the result the user wanted.
        onDeleted();
        return;
      }
      setError(formatErrorMessage(err, 'מחיקת הטיול נכשלה'));
      setDeleting(false);
    }
  }

  if (!confirming) {
    return (
      <button type="button" className="btn btn-danger" onClick={() => setConfirming(true)}>
        <TrashIcon size={16} />
        מחק טיול
      </button>
    );
  }

  return (
    <div className="delete-confirm" role="group" aria-label="אישור מחיקת טיול">
      <p className="delete-confirm-text">למחוק את הטיול? אי אפשר לבטל.</p>
      <div className="delete-confirm-actions">
        <button
          type="button"
          className="btn btn-danger"
          onClick={() => void handleConfirm()}
          disabled={deleting}
        >
          {deleting ? 'מוחק…' : 'כן, מחק'}
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          // Focus the safe choice first.
          autoFocus
          onClick={() => {
            setConfirming(false);
            setError(null);
          }}
          disabled={deleting}
        >
          ביטול
        </button>
      </div>
      {error && (
        <p className="delete-confirm-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
