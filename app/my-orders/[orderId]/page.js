'use client';

import { useEffect, useState, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '../../hooks/useAuth';
import OrderChat from '@/app/components/order/OrderChat';
import { toast } from 'sonner';

export default function OrderDetailPage() {
  const { user, isAuthenticated } = useAuth();
  const params = useParams();
  const router = useRouter();
  const orderId = params.orderId;
  
  const [order, setOrder] = useState(null);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [updatingItemId, setUpdatingItemId] = useState(null);
  const [updateError, setUpdateError] = useState('');
  const [noteDrafts, setNoteDrafts] = useState({});
  const [savingNoteItemId, setSavingNoteItemId] = useState(null);
  const [deletingOrder, setDeletingOrder] = useState(false);
  const [uploadSuccessMsg, setUploadSuccessMsg] = useState('');

  const fetchOrderAndItems = useCallback(async () => {
    if (!user?.email || !orderId) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/orders/user?email=${encodeURIComponent(user.email)}&orderId=${orderId}`);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to load order');
      }
      const data = await res.json();
      if (data.order) {
        setOrder(data.order);
        const nextItems = data.items || [];
        setItems(nextItems);
        const nextDrafts = {};
        nextItems.forEach((item) => {
          if (item?.id) nextDrafts[item.id] = item.customSizeNote || '';
        });
        setNoteDrafts(nextDrafts);
      } else {
        throw new Error('Order not found');
      }
    } catch (err) {
      setError(err.message || 'Failed to load order');
    } finally {
      setLoading(false);
    }
  }, [user?.email, orderId]);

  useEffect(() => {
    if (isAuthenticated && orderId) {
      fetchOrderAndItems();
    }
  }, [isAuthenticated, fetchOrderAndItems, orderId]);


  const formatDate = (d) => {
    if (!d) return '—';
    const parsed = new Date(d);
    if (Number.isNaN(parsed.getTime())) return d;
    return parsed.toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  };

  const workflowLabel = (w) => {
    const map = {
      order_review: 'Order Review',
      artwork_pending: 'Pending Artwork Approval',
      artwork_approved: 'Artwork Approved',
      in_production: 'On Production',
      ready_for_pickup: 'Ready for Store Pickup',
      ready_for_shipping: 'Ready for Shipping',
      shipped: 'Shipped',
      delivered: 'Delivered',
    };
    return map[w] || (w ? String(w).replace(/_/g, ' ') : '—');
  };

  const workflowBadge = (status) => {
    const styles = {
      order_review: 'bg-amber-100 text-amber-800',
      artwork_pending: 'bg-orange-100 text-orange-800',
      artwork_approved: 'bg-blue-100 text-blue-800',
      in_production: 'bg-indigo-100 text-indigo-800',
      ready_for_pickup: 'bg-emerald-100 text-emerald-800',
      ready_for_shipping: 'bg-teal-100 text-teal-800',
      shipped: 'bg-green-100 text-green-800',
      delivered: 'bg-green-200 text-green-900',
    };
    return (
      <span
        className={`inline-block px-3 py-1 rounded-full text-xs font-medium capitalize ${
          styles[status] || 'bg-gray-100 text-gray-800'
        }`}
      >
        {workflowLabel(status)}
      </span>
    );
  };

  const handleDeleteFile = async (itemId, fileUrl, fileType) => {
    if (!confirm('Are you sure you want to delete this file?')) return;
    
    try {
      setUpdatingItemId(itemId);
      setUpdateError('');
      
      const res = await fetch(`/api/order-items/${itemId}/files`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileUrl, fileType }),
      });
      
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to delete file');
      }

      // Update local state
      if (fileType === 'artwork_files_json') {
        setItems(prev => prev.map(item => 
          item.id === itemId 
            ? { ...item, artworkFiles: (item.artworkFiles || []).filter(url => url !== fileUrl) }
            : item
        ));
      } else if (fileType === 'reuploaded_artwork_json') {
        setItems(prev => prev.map(item => 
          item.id === itemId 
            ? { ...item, reuploadedArtworkFiles: (item.reuploadedArtworkFiles || []).filter(url => url !== fileUrl) }
            : item
        ));
      } else if (fileType === 'replacement_artwork_json') {
        setItems(prev => prev.map(item => 
          item.id === itemId 
            ? { ...item, replacementArtworkFiles: (item.replacementArtworkFiles || []).filter(url => url !== fileUrl) }
            : item
        ));
      } else if (fileType === 'requirement') {
        setItems(prev => prev.map(item => 
          item.id === itemId 
            ? { ...item, requirementFiles: item.requirementFiles.filter(url => url !== fileUrl) }
            : item
        ));
      }
      toast.success('File deleted successfully');
    } catch (err) {
      setUpdateError(err.message || 'Failed to delete file');
      toast.error(err.message || 'Failed to delete file');
    } finally {
      setUpdatingItemId(null);
    }
  };

  const handleUploadFile = async (itemId, file, fileType) => {
    try {
      setUpdatingItemId(itemId);
      setUpdateError('');

      // Check file size (20MB limit)
      if (file.size > 20 * 1024 * 1024) {
        setUpdateError('File size must be less than 20MB');
        return;
      }

      const formData = new FormData();
      formData.append('file', file);
      formData.append('folder', fileType);

      const uploadRes = await fetch('/api/upload', {
        method: 'POST',
        body: formData,
      });
      if (!uploadRes.ok) {
        const data = await uploadRes.json().catch(() => ({}));
        throw new Error(data.error || 'Upload failed');
      }
      const uploadJson = await uploadRes.json();
      const url = uploadJson.url;

      const apiEndpoint = fileType === 'artwork' ? `/api/order-items/${itemId}/artwork` : `/api/order-items/${itemId}/requirements`;
      const payload = { fileUrl: url, uploaderRole: 'customer' };
      if (fileType === 'artwork') {
        payload.replaceArtwork = false;
      }
      const res = await fetch(apiEndpoint, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to save file');
      }

      // Update local state
      if (fileType === 'artwork') {
        setItems(prev => prev.map(item => 
          item.id === itemId 
            ? { ...item, reuploadedArtworkFiles: [...(item.reuploadedArtworkFiles || []), url] }
            : item
        ));
      } else if (fileType === 'requirement') {
        setItems(prev => prev.map(item => 
          item.id === itemId 
            ? { 
                ...item, 
                requirementFiles: [...(item.requirementFiles || []), url], 
                requirementStatus: 'pending' 
              } 
            : item
        ));
      }
      toast.success('File uploaded successfully');
      if (fileType === 'artwork') {
        setUploadSuccessMsg('Artwork sent successfully!');
        setTimeout(() => setUploadSuccessMsg(''), 5000);
      }
    } catch (err) {
      setUpdateError(err.message || 'Failed to upload file');
      toast.error(err.message || 'Failed to upload file');
    } finally {
      setUpdatingItemId(null);
    }
  };

  const handleSaveNote = async (itemId) => {
    if (!itemId) return;
    const value = noteDrafts[itemId] ?? '';
    try {
      setSavingNoteItemId(itemId);
      setUpdateError('');
      const res = await fetch(`/api/order-items/${itemId}/artwork`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customSizeNote: value }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to save note');
      }
      setItems((prev) =>
        prev.map((item) =>
          item.id === itemId ? { ...item, customSizeNote: value } : item
        )
      );
    } catch (err) {
      setUpdateError(err.message || 'Failed to save note');
    } finally {
      setSavingNoteItemId(null);
    }
  };

  const handleApproveReplacement = async () => {
    if (!order?.id) return;
    if (!confirm('Approve the replacement artwork? This will move your order to production.')) return;
    try {
      setUpdatingItemId('approve-replacement');
      const res = await fetch(`/api/orders/user`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId: order.id, workflowStatus: 'in_production' }),
      });
      if (!res.ok) throw new Error('Failed to approve');
      setOrder(prev => prev ? { ...prev, workflowStatus: 'in_production' } : prev);
      toast.success('Artwork approved! Order moved to production.');
    } catch (err) {
      toast.error('Failed to approve artwork');
    } finally {
      setUpdatingItemId(null);
    }
  };

  const handleDeleteOrder = async () => {
    if (!order?.id) return;
    if (!confirm('Delete this order? All uploaded artwork files for this order will also be deleted.')) return;
    try {
      setDeletingOrder(true);
      setUpdateError('');
      const res = await fetch('/api/orders/user', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId: order.id }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to delete order');
      }
      router.push('/my-orders');
    } catch (err) {
      setUpdateError(err.message || 'Failed to delete order');
    } finally {
      setDeletingOrder(false);
    }
  };

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center px-4">
        <div className="max-w-md w-full bg-white rounded-xl shadow-lg p-8 space-y-4 text-center">
          <h1 className="text-2xl font-bold text-gray-900 mb-1">View Your Order</h1>
          <p className="text-sm text-gray-600">
            Please log in to view your order details.
          </p>
          <Link
            href="/login"
            className="inline-flex items-center justify-center px-6 py-2.5 rounded-lg bg-[#29b6f6] text-white font-semibold hover:bg-[#1e8fc4] transition"
          >
            Go to Login
          </Link>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-gray-500">Loading order details...</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center px-4">
        <div className="max-w-md w-full bg-white rounded-xl shadow-lg p-8 space-y-4 text-center">
          <h1 className="text-2xl font-bold text-gray-900 mb-1">Order Not Found</h1>
          <p className="text-sm text-gray-600">{error}</p>
          <div className="space-y-2">
            <Link
              href="/my-orders"
              className="inline-flex items-center justify-center px-6 py-2.5 rounded-lg bg-[#29b6f6] text-white font-semibold hover:bg-[#1e8fc4] transition"
            >
              Back to My Orders
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const hasAddrFields = (a) =>
    Boolean(a && (a.address || a.apt || a.apartmentOrSuite || a.city || a.state || a.zip));
  const isLocalDelivery =
    order?.deliveryMethod === 'local_delivery' ||
    order?.shippingService === 'local_delivery';
  const isDeliveryOrder = Boolean(
    order &&
      (order.deliveryMethod !== 'pickup' ||
        isLocalDelivery ||
        order.shippingService === 'standard_shipping' ||
        order.shippingService === 'review_required')
  );
  const displayShip = order
    ? hasAddrFields(order.shippingAddress)
      ? order.shippingAddress
      : isDeliveryOrder && hasAddrFields(order.billingAddress)
        ? order.billingAddress
        : null
    : null;

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-6">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <Link href="/my-orders" className="text-sm text-[#29b6f6] hover:text-[#1e8fc4] font-medium mb-2 inline-block">
              ← Back to My Orders
            </Link>
            <h1 className="text-2xl font-bold text-gray-900">Order Details</h1>
            <p className="text-sm text-gray-600">
              Order #{order?.orderNumber} • Signed in as <span className="font-medium">{user.email}</span>
            </p>
          </div>
          <div className="flex items-center gap-3">
            <Link
              href={`/my-orders/${order?.id}/invoice`}
              className="text-xs px-3 py-1.5 rounded-md bg-green-100 text-green-700 hover:bg-green-200 font-medium"
            >
              Print Invoice
            </Link>
            <button
              type="button"
              onClick={handleDeleteOrder}
              disabled={deletingOrder}
              className="text-xs px-3 py-1.5 rounded-md bg-red-100 text-red-700 hover:bg-red-200 disabled:opacity-60"
            >
              {deletingOrder ? 'Deleting...' : 'Delete order'}
            </button>
          </div>
        </div>

        {(updateError) && (
          <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg p-4 text-sm">
            {updateError}
          </div>
        )}

        {order && (
          <div className="bg-white rounded-lg shadow p-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm text-gray-500">Order #{order.orderNumber}</div>
                <div className="text-xs text-gray-400">
                  Placed on {formatDate(order.createdAt)}
                </div>
                {order.estimatedDeliveryDate && (
                  <div className="text-xs text-gray-500 mt-1">
                    Expected Delivery: <span className="font-semibold">{order.estimatedDeliveryDate}</span>
                  </div>
                )}
                {order.trackingNumber ? (
                  <div className="text-xs text-gray-500 mt-1 flex items-center gap-1">
                    <span>Tracking:</span>
                    <span className="font-semibold text-gray-800">{order.trackingNumber}</span>
                    {order.shippingCarrier && <span className="text-gray-400 capitalize">via {order.shippingCarrier}</span>}
                  </div>
                ) : (
                  <div className="text-xs text-gray-400 mt-1">Tracking: Pending shipment</div>
                )}
                <div className="text-xs text-gray-500 mt-1 capitalize flex items-center gap-1">
                  <span>Payment:</span>
                  <span className="font-medium text-gray-700">{order.paymentMethod ? order.paymentMethod.replace(/_/g, ' ') : (order.paidAt ? 'Credit Card' : 'Pending')}</span>
                  {order.paidAt ? (
                    <span className="text-green-600 bg-green-50 px-1.5 rounded-sm font-medium">Paid</span>
                  ) : (
                    <span className="text-amber-600 bg-amber-50 px-1.5 rounded-sm font-medium">Unpaid</span>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-3">
                {workflowBadge(order.workflowStatus)}
                <div className="text-sm font-semibold text-gray-900">
                  ${order.amountTotal.toFixed(2)}
                </div>
              </div>
            </div>

            {order.customerName && (
              <div className="border-t pt-4">
                <h3 className="text-sm font-semibold text-gray-900 mb-2">Customer Information</h3>
                <div className="text-sm text-gray-600 space-y-1">
                  <div><strong>Name:</strong> {order.customerName}</div>
                  <div><strong>Email:</strong> {order.customerEmail}</div>
                  {order.customerPhone && <div><strong>Phone:</strong> {order.customerPhone}</div>}
                </div>
              </div>
            )}

            {hasAddrFields(order.billingAddress) && (
              <div className="border-t pt-4">
                <h3 className="text-sm font-semibold text-gray-900 mb-2">Billing Address</h3>
                <div className="text-sm text-gray-600">
                  {order.billingAddress.address && (
                    <div>
                      {order.billingAddress.address}
                      {order.billingAddress.apt || order.billingAddress.apartmentOrSuite
                        ? `, ${order.billingAddress.apt || order.billingAddress.apartmentOrSuite}`
                        : ''}
                    </div>
                  )}
                  {(order.billingAddress.city || order.billingAddress.state || order.billingAddress.zip) && (
                    <div>
                      {[order.billingAddress.city, order.billingAddress.state].filter(Boolean).join(', ')}
                      {order.billingAddress.zip ? ` ${order.billingAddress.zip}` : ''}
                    </div>
                  )}
                </div>
              </div>
            )}

            {(isDeliveryOrder || hasAddrFields(order.shippingAddress)) && displayShip && (
              <div className="border-t pt-4">
                <h3 className="text-sm font-semibold text-gray-900 mb-2">
                  {isLocalDelivery ? 'Delivery Address (Local Delivery)' : 'Shipping Address'}
                </h3>
                <div className="text-sm text-gray-600">
                  {displayShip.address && (
                    <div>
                      {displayShip.address}
                      {displayShip.apt || displayShip.apartmentOrSuite
                        ? `, ${displayShip.apt || displayShip.apartmentOrSuite}`
                        : ''}
                    </div>
                  )}
                  {(displayShip.city || displayShip.state || displayShip.zip) && (
                    <div>
                      {[displayShip.city, displayShip.state].filter(Boolean).join(', ')}
                      {displayShip.zip ? ` ${displayShip.zip}` : ''}
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="border-t pt-4">
              <OrderChat orderId={order.id} role="customer" />
            </div>

            <div className="border-t pt-4">
              <h3 className="text-lg font-semibold text-gray-900 mb-4">Order Items</h3>
              <div className="space-y-6">
                {items.map((item, idx) => (
                  <div key={idx} className="border rounded-lg p-4 space-y-4">
                    <div className="flex justify-between items-start">
                      <div>
                        <div className="font-medium text-gray-900">{item.name}</div>
                        <div className="text-sm text-gray-500">
                          Qty {item.quantity} · ${item.unitPrice.toFixed(2)} each
                        </div>
                      </div>
                      <div className="text-sm font-semibold text-gray-900">
                        ${item.lineTotal.toFixed(2)}
                      </div>
                    </div>

                    {(() => {
                      const cust = item.customization || {};
                      const displaySource = cust.customizationsDisplay || cust;
                      const hiddenKeys = ['quotePayload', 'quoteSummary', 'mode', 'splitGroupId', 'splitSizeLabel', 'customizationsDisplay', 'artworkFiles', 'tempArtworkFiles', 'artworkReady', 'customSizeNote', 'splitQuote', 'customLineTotal', 'extraPrice', 'merchandiseSubtotal', 'shippingTierSubtotal', 'lineItems', 'quantity', 'id', 'price', 'name'];
                      const hasExplicitSize = Boolean(
                        displaySource.Size || displaySource.size || displaySource['Print Size']
                      );

                      const entries = Object.entries(displaySource).filter(([k, v]) => {
                        if (hiddenKeys.includes(k) || !v) return false;
                        if (hasExplicitSize && /size\s*breakdown/i.test(String(k))) return false;
                        return true;
                      });

                      const hasAnySizeEntry = entries.some(([k]) => /size/i.test(String(k)));
                      if (!hasAnySizeEntry) {
                        const breakdown = Array.isArray(cust.quoteSummary?.sizeBreakdown)
                          ? cust.quoteSummary.sizeBreakdown
                          : [];
                        if (breakdown.length > 0) {
                          const sizeText = breakdown
                            .filter((s) => s?.sizeLabel)
                            .map((s) => `${s.sizeLabel}${s.quantity ? `×${s.quantity}` : ''}`)
                            .join(', ');
                          if (sizeText) entries.unshift(['Size', sizeText]);
                        } else if (cust.splitSizeLabel) {
                          entries.unshift(['Size', cust.splitSizeLabel]);
                        }
                      }

                      if (entries.length === 0) return null;

                      return (
                        <div className="text-sm text-gray-600 space-y-1">
                          <strong>Customizations:</strong>
                          {entries.map(([k, v]) => (
                            <div key={k}>
                              <span className="font-semibold capitalize">{k.replace(/([A-Z])/g, ' $1').trim()}:</span>{' '}
                              {String(v).startsWith('http') ? (
                                <a
                                  href={String(v)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[#29b6f6] hover:underline hover:text-[#0288d1]"
                                  download
                                >
                                  {String(v)}
                                </a>
                              ) : (
                                String(v)
                              )}
                            </div>
                          ))}
                        </div>
                      );
                    })()}

                    {item.customization && item.customization.lineItems && item.customization.lineItems.length > 0 && (
                      <div className="text-sm text-gray-600 mt-4">
                        <strong className="uppercase text-xs text-gray-500 mb-2 block">Quote Breakdown</strong>
                        <ul className="space-y-1">
                          {item.customization.lineItems.map((line, i) => (
                            <li key={i} className="flex justify-between w-full sm:w-2/3 md:w-1/2">
                              <span>{line.label}</span>
                              <span>${Number(line.amount || 0).toFixed(2)}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div className="space-y-3">
                      <div>
                        <label className="block text-sm font-semibold text-gray-800 mb-1">
                          Custom size / notes
                        </label>
                        <textarea
                          value={noteDrafts[item.id] ?? item.customSizeNote ?? ''}
                          onChange={(e) =>
                            setNoteDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                          }
                          rows={2}
                          className="w-full rounded-md border border-gray-200 px-3 py-2 text-sm text-gray-700 focus:outline-none focus:ring-1 focus:ring-[#29b6f6]"
                          placeholder="e.g., 24in x 36in, bleed on all sides..."
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveNote(item.id)}
                          disabled={savingNoteItemId === item.id}
                          className="mt-2 inline-flex items-center rounded-md bg-[#29b6f6] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1e8fc4] disabled:opacity-60"
                        >
                          {savingNoteItemId === item.id ? 'Saving...' : 'Save note'}
                        </button>
                      </div>

                      <div className="space-y-6">
                        {/* 1. Original Artwork */}
                        <div>
                          <h4 className="text-sm font-semibold text-gray-800 mb-2">Original Artwork</h4>
                          {item.artworkFiles?.length > 0 ? (
                            <div className="space-y-2">
                              {item.artworkFiles.map((url, i) => (
                                <div key={`orig-${i}`} className="flex items-center justify-between p-2 bg-gray-50 rounded">
                                  <a
                                    href={`/api/order-items/${item.id}/artwork/${i}?type=original&t=${Date.now()}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-[#29b6f6] hover:text-[#1e8fc4] text-sm truncate flex-1"
                                  >
                                    Original File {i + 1}
                                  </a>
                                  <a
                                    href={`/api/order-items/${item.id}/artwork/${i}?type=original&download=1`}
                                    className="ml-2 text-[#29b6f6] hover:text-[#1e8fc4] text-sm"
                                  >
                                    Download
                                  </a>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <p className="text-sm text-gray-500">No original artwork uploaded.</p>
                          )}
                        </div>

                        {/* 2. Admin Suggested Replacement */}
                        {item.replacementArtworkFiles?.length > 0 && (
                          <div className="pt-4 border-t border-gray-200">
                            <div className="flex items-center justify-between mb-2">
                              <h4 className="text-sm font-semibold text-gray-800">Admin Suggested Replacement</h4>
                            </div>
                            <div className="space-y-4 mb-4">
                              {item.replacementArtworkFiles.map((url, i) => {
                                const isImage = /\.(jpg|jpeg|png|gif|webp)(\?|$)/i.test(url);
                                const viewUrl = `/api/order-items/${item.id}/artwork/${i}?type=replacement&t=${Date.now()}`;
                                const downloadUrl = `/api/order-items/${item.id}/artwork/${i}?type=replacement&download=1`;
                                
                                return (
                                  <div key={`repl-${i}`} className="flex flex-col gap-2 p-3 bg-green-50/50 rounded border border-green-200">
                                    {isImage && (
                                      <div className="rounded overflow-hidden bg-white flex justify-center p-2 border border-green-100">
                                        <img 
                                          src={viewUrl} 
                                          alt={`Replacement File ${i + 1}`} 
                                          className="max-w-full max-h-[200px] object-contain rounded-sm"
                                        />
                                      </div>
                                    )}
                                    <div className="flex items-center justify-between bg-white p-2 rounded border border-green-100">
                                      <a
                                        href={viewUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-green-700 hover:text-green-900 text-sm truncate flex-1 font-medium flex items-center gap-1"
                                      >
                                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                                        </svg>
                                        View File {i + 1}
                                      </a>
                                      <a
                                        href={downloadUrl}
                                        className="ml-2 text-green-700 hover:text-green-900 text-sm font-medium flex items-center gap-1 bg-green-100 px-2 py-1 rounded"
                                      >
                                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                                        </svg>
                                        Download
                                      </a>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                            {order.workflowStatus === 'artwork_pending' && (
                              <button
                                type="button"
                                onClick={handleApproveReplacement}
                                disabled={updatingItemId === 'approve-replacement'}
                                className="inline-flex items-center px-4 py-2 rounded-md bg-green-600 text-white text-sm font-semibold hover:bg-green-700 disabled:opacity-60"
                              >
                                {updatingItemId === 'approve-replacement' ? 'Approving...' : 'Approve Replacement Artwork'}
                              </button>
                            )}
                          </div>
                        )}

                        {/* 3. My Reuploaded Artwork */}
                        <div className="pt-4 border-t border-gray-200">
                          <div className="flex items-center justify-between mb-2">
                            <h4 className="text-sm font-semibold text-gray-800">My Reuploaded Artwork</h4>
                            <span className="text-xs text-gray-500">Max 20MB per file</span>
                          </div>
                          
                          {item.reuploadedArtworkFiles?.length > 0 ? (
                            <div className="space-y-2 mb-3">
                              {item.reuploadedArtworkFiles.map((url, i) => (
                                <div key={`reup-${i}`} className="flex items-center justify-between p-2 bg-yellow-50 rounded border border-yellow-200">
                                  <a
                                    href={`/api/order-items/${item.id}/artwork/${i}?type=reuploaded&t=${Date.now()}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-yellow-700 hover:text-yellow-900 text-sm truncate flex-1"
                                  >
                                    Reuploaded File {i + 1}
                                  </a>
                                  <a
                                    href={`/api/order-items/${item.id}/artwork/${i}?type=reuploaded&download=1`}
                                    className="ml-2 text-yellow-700 hover:text-yellow-900 text-sm"
                                  >
                                    Download
                                  </a>
                                  <button
                                    onClick={() => handleDeleteFile(item.id, url, 'reuploaded_artwork_json')}
                                    disabled={updatingItemId === item.id}
                                    className="ml-2 text-red-600 hover:text-red-800 text-sm disabled:opacity-50 font-medium"
                                  >
                                    Delete
                                  </button>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <p className="text-sm text-gray-500 mb-3">No reuploaded files yet.</p>
                          )}
                          
                          {uploadSuccessMsg && updatingItemId !== item.id && (
                            <div className="text-sm font-semibold text-green-600 mb-3 bg-green-50 p-2 rounded border border-green-200">
                              ✓ {uploadSuccessMsg}
                            </div>
                          )}
                          
                          <label className="inline-flex items-center gap-2 rounded-md border border-gray-300 bg-gray-50 px-3 py-2 text-sm font-medium text-gray-700 cursor-pointer hover:bg-gray-100">
                            <span>{updatingItemId === item.id ? 'Uploading...' : 'Upload Reuploaded Artwork'}</span>
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              disabled={updatingItemId === item.id}
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                if (!file || !item.id) return;
                                await handleUploadFile(item.id, file, 'artwork');
                                if (e.target) e.target.value = '';
                              }}
                            />
                          </label>
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-2">
                          <h4 className="text-sm font-semibold text-gray-800">Requirements file (PDF/TXT/Image)</h4>
                          <span className={`text-xs px-2 py-0.5 rounded-full border ${
                            item.requirementStatus === 'approved'
                              ? 'bg-green-50 border-green-200 text-green-800'
                              : item.requirementStatus === 'rejected'
                                ? 'bg-red-50 border-red-200 text-red-700'
                                : item.requirementStatus === 'pending'
                                  ? 'bg-amber-50 border-amber-200 text-amber-800'
                                  : 'bg-gray-50 border-gray-200 text-gray-600'
                          }`}>
                            {item.requirementStatus || 'none'}
                          </span>
                        </div>

                        {item.requirementFiles && item.requirementFiles.length > 0 ? (
                          <div className="space-y-2">
                            {item.requirementFiles.map((url, i) => (
                              <div key={i} className="flex items-center justify-between p-2 bg-gray-50 rounded">
                                <a
                                  href={url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[#29b6f6] hover:text-[#1e8fc4] text-sm truncate flex-1"
                                >
                                  File {i + 1}
                                </a>
                                <button
                                  onClick={() => handleDeleteFile(item.id, url, 'requirement')}
                                  disabled={updatingItemId === item.id}
                                  className="ml-2 text-red-600 hover:text-red-800 text-sm disabled:opacity-50"
                                >
                                  Delete
                                </button>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="text-sm text-gray-500">No requirements files uploaded yet.</p>
                        )}

                        {item.requirementReviewNotes && (
                          <p className="text-sm text-gray-600 bg-blue-50 p-2 rounded">
                            <strong>Admin note:</strong> {item.requirementReviewNotes}
                          </p>
                        )}

                        <label className="inline-flex items-center gap-2 rounded-md border border-gray-300 bg-gray-50 px-3 py-2 text-sm font-medium text-gray-700 cursor-pointer hover:bg-gray-100">
                          <span>{updatingItemId === item.id ? 'Uploading...' : 'Upload PDF/TXT/Image'}</span>
                          <input
                            type="file"
                            accept="application/pdf,text/plain,.pdf,.txt,image/*"
                            className="hidden"
                            disabled={updatingItemId === item.id}
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              if (!file || !item.id) return;
                              await handleUploadFile(item.id, file, 'requirement');
                              if (e.target) e.target.value = '';
                            }}
                          />
                        </label>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
