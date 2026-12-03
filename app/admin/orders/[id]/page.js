'use client';

import React, { useEffect, useState } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { useAdmin } from '../../../hooks/useAdmin';
import Link from 'next/link';
import OrderChat from '@/app/components/order/OrderChat';
import { toast } from 'sonner';

export default function AdminOrderDetailPage() {
   const router = useRouter();
   const params = useParams();
   const { adminUser, adminLoading } = useAdmin();
   const [order, setOrder] = useState(null);
   const [items, setItems] = useState([]);
   const [loading, setLoading] = useState(true);
   const [saving, setSaving] = useState(false);
   const [updatingArtworkItemId, setUpdatingArtworkItemId] = useState(null);
   const [deletingOrder, setDeletingOrder] = useState(false);
   const [creatingShipment, setCreatingShipment] = useState(false);
   const [shipmentServiceType, setShipmentServiceType] = useState('FEDEX_GROUND');
   const [shipmentError, setShipmentError] = useState('');
   const [uploadSuccessMsg, setUploadSuccessMsg] = useState('');
   const [feeAmount, setFeeAmount] = useState('');
   const [generatingLink, setGeneratingLink] = useState(false);
   const [paymentLink, setPaymentLink] = useState('');

   useEffect(() => {
     if (!adminLoading && !adminUser) router.push('/admin/login');
   }, [adminUser, adminLoading, router]);

   useEffect(() => {
     if (!adminUser || !params?.id) return;
    const fetchOrder = async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/admin/orders/${params.id}`);
        if (res.ok) {
          const data = await res.json();
          setOrder(data.order);
          setItems(data.items || []);
        } else {
          setOrder(null);
          setItems([]);
        }
      } catch {
        setOrder(null);
        setItems([]);
      } finally {
        setLoading(false);
      }
    };
    fetchOrder();
  }, [adminUser, params?.id]);

  if (adminLoading || !adminUser) return null;

  const formatDate = (d) => {
    if (!d) return '—';
    const parsed = new Date(d);
    if (Number.isNaN(parsed.getTime())) return d;
    return parsed.toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  };

  const handleUpdate = async (patch) => {
    if (!order) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/orders/${order.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        const updated = { ...order, ...patch };
        if (data.workflowStatus) {
          updated.workflowStatus = data.workflowStatus;
        }
        setOrder(updated);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteArtwork = async (itemId, fileUrl, fileType) => {
    if (!itemId || !fileUrl) return;
    try {
      setUpdatingArtworkItemId(itemId);
      const res = await fetch(`/api/order-items/${itemId}/files`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileUrl, fileType }),
      });
      if (!res.ok) throw new Error('Failed');
      setItems((prev) =>
        prev.map((item) => {
          if (item.id === itemId) {
            const newItem = { ...item };
            if (fileType === 'artwork_files_json') {
              newItem.artworkFiles = (item.artworkFiles || []).filter((url) => url !== fileUrl);
            } else if (fileType === 'reuploaded_artwork_json') {
              newItem.reuploadedArtworkFiles = (item.reuploadedArtworkFiles || []).filter((url) => url !== fileUrl);
            } else if (fileType === 'replacement_artwork_json') {
              newItem.replacementArtworkFiles = (item.replacementArtworkFiles || []).filter((url) => url !== fileUrl);
            }
            return newItem;
          }
          return item;
        })
      );
      toast.success('File deleted successfully');
    } catch (err) {
      toast.error('Failed to delete file');
    } finally {
      setUpdatingArtworkItemId(null);
    }
  };

  const handleUploadArtwork = async (itemId, file) => {
    if (!file || !itemId) return;
    try {
      setUpdatingArtworkItemId(itemId);
      const formData = new FormData();
      formData.append('file', file);
      const uploadRes = await fetch('/api/artwork/temp-upload', {
        method: 'POST',
        body: formData,
      });
      if (!uploadRes.ok) return;
      const uploadJson = await uploadRes.json();
      const res = await fetch(`/api/order-items/${itemId}/artwork`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileUrl: uploadJson.tempId, replaceArtwork: false, uploaderRole: 'admin' }), // Admin appends replacement artwork
      });
      if (!res.ok) return;
      const saved = await res.json().catch(() => ({}));
      setItems((prev) =>
        prev.map((item) => {
          if (item.id === itemId) {
            return { 
              ...item, 
              replacementArtworkFiles: saved.targetColumn === 'replacement_artwork_json' ? (saved.artworkFiles || []) : (item.replacementArtworkFiles || [])
            };
          }
          return item;
        })
      );
      setOrder((prev) => (prev ? { ...prev, workflowStatus: 'artwork_pending' } : prev));
      toast.success('Artwork uploaded successfully');
      setUploadSuccessMsg('Replacement artwork sent to customer successfully!');
      setTimeout(() => setUploadSuccessMsg(''), 5000);
    } catch (err) {
      toast.error('Failed to upload artwork');
    } finally {
      setUpdatingArtworkItemId(null);
    }
  };

  const handleDeleteOrder = async () => {
    if (!order?.id) return;
    if (!confirm('Delete this order? This also deletes artwork files from uploads.')) return;
    try {
      setDeletingOrder(true);
      const res = await fetch(`/api/admin/orders/${order.id}`, { method: 'DELETE' });
      if (!res.ok) return;
      router.push('/admin/orders');
    } finally {
      setDeletingOrder(false);
    }
  };

  const handleGeneratePaymentLink = async () => {
    if (!order?.id || !feeAmount) return;
    try {
      setGeneratingLink(true);
      const res = await fetch('/api/admin/stripe/create-payment-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: order.id,
          amount: parseFloat(feeAmount),
          description: `Oversize Shipping & Handling Fee for Order #${order.orderNumber}`
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to generate link');
      setPaymentLink(data.url);
      toast.success('Payment link generated');
    } catch (err) {
      toast.error(err.message || 'Failed to generate link');
    } finally {
      setGeneratingLink(false);
    }
  };

  const handleCreateShipment = async () => {
    if (!order?.id) return;
    try {
      setCreatingShipment(true);
      setShipmentError('');
      const res = await fetch(`/api/admin/orders/${order.id}/shipment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serviceType: shipmentServiceType }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to create shipment');
      }
      setOrder((prev) =>
        prev
          ? {
              ...prev,
              trackingNumber: data.trackingNumber || prev.trackingNumber,
              workflowStatus: data.workflowStatus || 'shipped',
              deliveryStatus: 'out_for_delivery',
            }
          : prev
      );
      if (data?.label) {
        const href = `data:application/pdf;base64,${data.label}`;
        const link = document.createElement('a');
        link.href = href;
        link.download = `label-${data.trackingNumber || order.orderNumber}.pdf`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      }
    } catch (err) {
      setShipmentError(err.message || 'Failed to create shipment');
    } finally {
      setCreatingShipment(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-gray-50 min-h-screen flex items-center justify-center">
        <p className="text-gray-500">Loading order...</p>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="bg-gray-50 min-h-screen">
        <div className="max-w-3xl mx-auto px-4 py-16 text-center">
          <p className="text-gray-600 mb-4">Order not found.</p>
          <Link href="/admin/orders" className="text-[#29b6f6] hover:underline">
            Back to Orders
          </Link>
        </div>
      </div>
    );
  }

  const formatAddr = (a) =>
    a
      ? [a.address, a.apt || a.apartmentOrSuite, a.city, a.state, a.zip]
          .filter(Boolean)
          .join(', ')
      : '';

  const addr = order.billingAddress || {};
  const fullAddress = formatAddr(addr);

  const ship = order.shippingAddress || {};
  const rawFullShipping = formatAddr(ship);
  const isLocalDelivery =
    order.deliveryMethod === 'local_delivery' ||
    order.shippingService === 'local_delivery';
  const isDeliveryOrder =
    order.deliveryMethod !== 'pickup' ||
    isLocalDelivery ||
    order.shippingService === 'standard_shipping' ||
    order.shippingService === 'review_required';
  const fullShipping = rawFullShipping || (isDeliveryOrder ? fullAddress : '');
  const shippingZip = ship.zip || (isDeliveryOrder ? addr.zip : '');
  const deliveryMethodLabel = isLocalDelivery
    ? 'Local Delivery'
    : order.shippingService === 'standard_shipping'
      ? 'Standard Shipping'
      : order.shippingService === 'review_required'
        ? 'Shipping Review Required'
        : order.deliveryMethod === 'shipping'
          ? order.shippingServiceName || 'Shipping'
          : 'Store Pickup';

  return (
    <div className="bg-gray-50 min-h-screen">
      <div className="bg-white shadow">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <div className="mb-4">
            <button onClick={() => router.back()} className="text-sm font-medium text-[#29b6f6] hover:text-[#1e8fc4] flex items-center gap-1 w-fit bg-transparent border-none cursor-pointer">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" /></svg>
              Back to Orders
            </button>
          </div>
          <div className="flex justify-between items-center flex-wrap gap-4">
            <h1 className="text-2xl font-bold text-gray-900">Order {order.orderNumber}</h1>
          <div className="flex items-center gap-3">
            <Link
              href={`/admin/orders/${order.id}/invoice`}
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
      </div>
    </div>
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        {/* Status & Dates */}
        <div className="bg-white rounded-lg shadow p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="text-sm text-gray-500">Workflow</div>
              <select
                className="text-sm border border-gray-300 rounded-md px-2 py-1"
                value={order.workflowStatus || 'order_review'}
                onChange={(e) =>
                  handleUpdate({ workflowStatus: e.target.value })
                }
              >
                <option value="order_review">Order Review</option>
                <option value="artwork_pending">Pending Artwork Approval</option>
                <option value="artwork_approved">Artwork Approved</option>
                <option value="in_production">On Production</option>
                <option value="ready_for_pickup">Ready for Store Pickup</option>
                <option value="ready_for_shipping">Ready for Shipping</option>
                <option value="shipped">Shipped</option>
                <option value="delivered">Delivered to customer</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 text-sm">
            <div>
              <span className="text-gray-500">Placed</span>
              <div className="font-medium">{formatDate(order.createdAt)}</div>
            </div>
            {order.paidAt && (
              <div>
                <span className="text-gray-500">Paid</span>
                <div className="font-medium">{formatDate(order.paidAt)}</div>
              </div>
            )}
            <div>
              <span className="text-gray-500">Estimated Completion</span>
              <div className="flex items-center gap-2">
                <input
                  type="datetime-local"
                  className="mt-1 block w-full border border-gray-300 rounded-md px-2 py-1 text-xs"
                  value={order.estimatedCompletionAt || ''}
                  onChange={(e) =>
                    handleUpdate({ estimatedCompletionAt: e.target.value || null })
                  }
                />
              </div>
            </div>
            <div>
              <span className="text-gray-500">Expected Delivery</span>
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  className="mt-1 block w-full border border-gray-300 rounded-md px-2 py-1 text-xs"
                  value={order.estimatedDeliveryDate ? order.estimatedDeliveryDate.split('T')[0] : ''}
                  onChange={(e) =>
                    handleUpdate({ estimatedDeliveryDate: e.target.value ? `${e.target.value}T12:00:00.000Z` : null })
                  }
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-sm">
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                className="rounded"
                checked={order.rush || false}
                onChange={(e) => handleUpdate({ rush: e.target.checked })}
              />
              <span className="font-medium text-red-600">Rush Order</span>
            </label>
            <div className="flex items-center gap-2">
              <span className="text-gray-500">Assigned Staff</span>
              <input
                type="text"
                className="border border-gray-300 rounded-md px-2 py-1 text-xs"
                defaultValue={order.assignedStaff || ''}
                onBlur={(e) =>
                  handleUpdate({ assignedStaff: e.target.value || null })
                }
              />
            </div>
          </div>

          {saving && (
            <div className="text-xs text-gray-400">Saving changes…</div>
          )}
        </div>
        {/* Customer */}
        <div className="bg-white rounded-lg shadow p-6 space-y-4">
          <h2 className="font-semibold text-gray-900">Customer</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div className="space-y-2">
              <div>
                <span className="text-gray-500">Name</span>
                <div className="font-medium">{order.customerName || '—'}</div>
              </div>
              <div>
                <span className="text-gray-500">Email</span>
                <div className="font-medium">
                  {order.customerEmail ? (
                    <a
                      href={`mailto:${order.customerEmail}`}
                      className="text-[#29b6f6] hover:underline"
                    >
                      {order.customerEmail}
                    </a>
                  ) : (
                    '—'
                  )}
                </div>
              </div>
              {order.customerPhone && (
                <div>
                  <span className="text-gray-500">Phone</span>
                  <div className="font-medium">
                    <a
                      href={`tel:${order.customerPhone}`}
                      className="text-[#29b6f6] hover:underline"
                    >
                      {order.customerPhone}
                    </a>
                  </div>
                </div>
              )}
            </div>
            <div className="space-y-2">
              {fullAddress && (
                <div>
                  <span className="text-gray-500">Billing Address</span>
                  <div className="font-medium">{fullAddress}</div>
                </div>
              )}
              {(rawFullShipping || isDeliveryOrder) && (
                <div>
                  <span className="text-gray-500">
                    {isLocalDelivery ? 'Delivery Address (Local Delivery)' : 'Shipping Address'}
                  </span>
                  <div className="font-medium">{fullShipping || 'Not provided'}</div>
                  {!rawFullShipping && fullAddress && isDeliveryOrder && (
                    <div className="text-xs text-gray-400">Same as billing address</div>
                  )}
                  {shippingZip && (
                    <div className="text-xs text-gray-500 mt-1">
                      {isLocalDelivery ? 'Delivery ZIP' : 'Shipping ZIP'}: {shippingZip}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
          {order.orderNotes && (
            <div className="mt-4 pt-4 border-t">
              <span className="text-gray-500 text-sm">Customer Order Note</span>
              <div className="text-sm font-medium text-gray-900 mt-1 bg-gray-50 p-3 rounded border">
                {order.orderNotes}
              </div>
            </div>
          )}
        </div>

        {/* Shipping / Delivery */}
        <div className="bg-white rounded-lg shadow p-6 space-y-4">
          <h2 className="font-semibold text-gray-900">Shipping & Delivery</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm bg-gray-50 p-3 rounded-md border border-gray-100">
            <div>
              <span className="text-gray-500">Method</span>
              <div className="font-medium text-gray-900">{deliveryMethodLabel}</div>
            </div>
            {isDeliveryOrder && (
              <div>
                <span className="text-gray-500">
                  {isLocalDelivery ? 'Delivery Address' : 'Shipping Address'}
                </span>
                <div className="font-medium text-gray-900">{fullShipping || 'Not provided'}</div>
              </div>
            )}
          </div>
          {order.shippingReviewRequired && (
            <div className="rounded-md border border-amber-200 bg-amber-50 p-3">
              <div className="flex items-center gap-2">
                <svg className="w-5 h-5 text-amber-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
                <span className="font-semibold text-amber-800">Shipping Review Required</span>
              </div>
              <p className="text-xs text-amber-700 mt-1">
                This order contains oversized items requiring manual shipping review.
              </p>
              
              <div className="mt-4 pt-4 border-t border-amber-200/50">
                <span className="text-sm font-semibold text-amber-900">Generate Oversize Shipping Fee Link</span>
                <div className="mt-2 flex flex-col sm:flex-row gap-2 items-start sm:items-center">
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 text-sm">$</span>
                    <input 
                      type="number"
                      placeholder="0.00"
                      value={feeAmount}
                      onChange={(e) => setFeeAmount(e.target.value)}
                      className="pl-6 border border-gray-300 rounded-md px-3 py-1.5 text-sm w-32"
                      min="0"
                      step="0.01"
                    />
                  </div>
                  <button 
                    onClick={handleGeneratePaymentLink}
                    disabled={generatingLink || !feeAmount}
                    className="text-xs px-3 py-2 rounded-md bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-60 font-medium"
                  >
                    {generatingLink ? 'Generating...' : 'Generate Link'}
                  </button>
                </div>
                {paymentLink && (
                  <div className="mt-3 bg-white p-3 rounded border border-gray-200">
                    <span className="text-xs font-semibold text-gray-700 block mb-2">Message Template (Ready to send to customer):</span>
                    <div className="relative bg-gray-50 p-3 rounded border border-gray-200 text-sm text-gray-800 font-mono">
                      <div>Order ID: #{order.orderNumber}</div>
                      <div>Reason for link: Over size product Shipping & Handling Fee</div>
                      <div className="mt-2">Payment Link:</div>
                      <div className="break-all text-[#29b6f6] underline">{paymentLink}</div>
                      
                      <button 
                        onClick={() => {
                          const text = `Order ID: #${order.orderNumber}\nReason for link: Over size product Shipping & Handling Fee\nPayment Link: ${paymentLink}`;
                          navigator.clipboard.writeText(text);
                          toast.success('Message copied to clipboard');
                        }}
                        className="absolute top-2 right-2 text-xs px-2 py-1 bg-white border border-gray-300 hover:bg-gray-100 rounded shadow-sm"
                      >
                        Copy Message
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
          {order.deliveryMethod === 'shipping' && (
            <div className="rounded-md border border-gray-200 p-3 bg-gray-50">
              <div className="text-xs font-semibold text-gray-600 uppercase mb-2">FedEx Shipment</div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={shipmentServiceType}
                  onChange={(e) => setShipmentServiceType(e.target.value)}
                  className="text-xs border border-gray-300 rounded-md px-2 py-1 bg-white"
                  disabled={creatingShipment || Boolean(order.trackingNumber)}
                >
                  <option value="FEDEX_GROUND">FedEx Ground</option>
                  <option value="FEDEX_2_DAY">FedEx 2 Day</option>
                  <option value="FEDEX_EXPRESS_SAVER">FedEx Express Saver</option>
                  <option value="PRIORITY_OVERNIGHT">FedEx Priority Overnight</option>
                </select>
                <button
                  type="button"
                  onClick={handleCreateShipment}
                  disabled={
                    creatingShipment ||
                    Boolean(order.trackingNumber) ||
                    order.workflowStatus !== 'ready_for_shipping'
                  }
                  className="text-xs px-3 py-1.5 rounded-md bg-[#29b6f6] text-white hover:bg-[#1e8fc4] disabled:opacity-60"
                >
                  {creatingShipment ? 'Creating shipment...' : 'Create shipment & tracking'}
                </button>
                {order.workflowStatus !== 'ready_for_shipping' && !order.trackingNumber && (
                  <span className="text-xs text-amber-700">
                    Set workflow to Ready for Shipping first.
                  </span>
                )}
              </div>
              {shipmentError && <div className="text-xs text-red-700 mt-2">{shipmentError}</div>}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
            <div>
              <span className="text-gray-500">Delivery Type</span>
              <select
                className="mt-1 block w-full border border-gray-300 rounded-md px-2 py-1 text-xs"
                value={order.deliveryType || ''}
                onChange={(e) =>
                  handleUpdate({ deliveryType: e.target.value || null })
                }
              >
                <option value="">Not set</option>
                <option value="standard">Standard</option>
                <option value="rush">Rush</option>
                <option value="same_day">Same-Day</option>
                <option value="after_hours">After-Hours</option>
              </select>
            </div>
            <div>
              <span className="text-gray-500">Delivery Status</span>
              <select
                className="mt-1 block w-full border border-gray-300 rounded-md px-2 py-1 text-xs"
                value={order.deliveryStatus || ''}
                onChange={(e) =>
                  handleUpdate({ deliveryStatus: e.target.value || null })
                }
              >
                <option value="">Not set</option>
                <option value="scheduled">Scheduled</option>
                <option value="out_for_delivery">Out for Delivery</option>
                <option value="delivered">Delivered</option>
                <option value="failed">Failed</option>
              </select>
            </div>
            <div>
              <span className="text-gray-500">Tracking Number</span>
              <input
                type="text"
                className="mt-1 block w-full border border-gray-300 rounded-md px-2 py-1 text-xs"
                defaultValue={order.trackingNumber || ''}
                onBlur={(e) =>
                  handleUpdate({ trackingNumber: e.target.value || null })
                }
              />
            </div>
          </div>
        </div>

        {/* Payment Summary */}
        <div className="bg-white rounded-lg shadow p-6 space-y-3 text-sm">
          <h2 className="font-semibold text-gray-900">Pricing & Payment</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1">
              <div className="flex justify-between">
                <span className="text-gray-600">Base Subtotal</span>
                <span>${order.amountSubtotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-600">Discounts</span>
                <span>
                  -${(order.discountAmount || 0).toFixed(2)}
                  {order.couponCode ? ` (${order.couponCode})` : ''}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-600">Tax</span>
                <span>${order.amountTax.toFixed(2)}</span>
              </div>
            </div>
            <div className="space-y-2">
              <div>
                <span className="text-gray-600">Payment Method</span>
                <input
                  type="text"
                  className="mt-1 block w-full border border-gray-300 rounded-md px-2 py-1 text-xs"
                  defaultValue={order.paymentMethod || ''}
                  onBlur={(e) =>
                    handleUpdate({ paymentMethod: e.target.value || null })
                  }
                />
              </div>
            </div>
          </div>
          {/* Shipping / delivery row */}
          {(order.shippingAmount > 0 || isDeliveryOrder) && (
            <div className="flex justify-between text-sm">
              <span className="text-gray-600">
                {isLocalDelivery ? 'Local Delivery' : 'Shipping'}
                {order.shippingServiceName && order.shippingServiceName !== (isLocalDelivery ? 'Local Delivery' : 'Shipping')
                  ? ` (${order.shippingServiceName})`
                  : ''}
                {order.shippingCarrier ? ` via ${order.shippingCarrier}` : ''}
              </span>
              <span>
                {order.shippingAmount > 0 ? `$${order.shippingAmount.toFixed(2)}` : 'FREE ($0.00)'}
              </span>
            </div>
          )}
          <div className="flex justify-between pt-2 border-t mt-2 text-base font-semibold">
            <span>Total</span>
            <span>${order.amountTotal.toFixed(2)}</span>
          </div>
        </div>

        {/* Order Chat */}
        <div className="bg-white rounded-lg shadow overflow-hidden">
          <OrderChat orderId={order.id} role="admin" />
        </div>

        {/* Items */}
        <div className="bg-white rounded-lg shadow overflow-hidden">
          <h2 className="font-semibold text-gray-900 p-6 pb-0">Items</h2>
          <table className="w-full mt-4">
            <thead className="bg-gray-50 border-y">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-700 uppercase">Product</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-700 uppercase">Qty</th>
                <th className="px-6 py-3 text-right text-xs font-medium text-gray-700 uppercase">Unit Price</th>
                <th className="px-6 py-3 text-right text-xs font-medium text-gray-700 uppercase">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {items.map((item, idx) => (
                <React.Fragment key={idx}>
                  <tr>
                    <td className="px-6 py-4 text-sm font-medium text-gray-900">
                      {item.name}
                      {item.productId && (
                        <span className="block text-xs text-gray-500 font-normal">{item.productId}</span>
                      )}
                    </td>
                    <td className="px-6 py-4 text-sm text-gray-600">{item.quantity}</td>
                    <td className="px-6 py-4 text-sm text-gray-600 text-right">
                      ${item.unitPrice.toFixed(2)}
                    </td>
                    <td className="px-6 py-4 text-sm font-medium text-gray-900 text-right">
                      ${item.lineTotal.toFixed(2)}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-6 pb-4 pt-0" colSpan={4}>
                      <div className="rounded-lg border border-gray-200 bg-gray-50 p-4 text-sm space-y-6">
                        {/* 1. Original Artwork */}
                        <div>
                          <div id="artwork" className="text-xs font-semibold text-gray-500 uppercase mb-3">Original Artwork</div>
                          {item.artworkFiles?.length > 0 ? (
                            <div className="flex flex-wrap gap-4 items-start">
                              {item.artworkFiles.map((url, i) => (
                                <div key={`orig-${i}`} className="flex flex-col gap-2 items-start">
                                  <img
                                    src={`/api/order-items/${item.id}/artwork/${i}?type=original&t=${Date.now()}`}
                                    alt={`Original Artwork ${i + 1}`}
                                    className="max-w-[200px] rounded-md border border-gray-200"
                                  />
                                  <a
                                    href={`/api/order-items/${item.id}/artwork/${i}?type=original&download=1`}
                                    download
                                    className="inline-flex items-center px-2.5 py-1 rounded-md bg-[#29b6f6] text-white text-xs font-semibold hover:bg-[#1e8fc4]"
                                  >
                                    Download file
                                  </a>
                                  <button
                                    type="button"
                                    disabled={updatingArtworkItemId === item.id}
                                    onClick={() => handleDeleteArtwork(item.id, url, 'artwork_files_json')}
                                    className="text-xs font-semibold text-red-600 hover:text-red-800 disabled:opacity-60"
                                  >
                                    Delete file
                                  </button>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="text-xs text-gray-500">No original artwork uploaded.</div>
                          )}
                        </div>

                        {/* 2. Customer Reuploaded Artwork */}
                        {item.reuploadedArtworkFiles?.length > 0 && (
                          <div className="pt-4 border-t border-gray-200">
                            <div className="text-xs font-semibold text-gray-500 uppercase mb-3">Customer Reuploaded Artwork</div>
                            <div className="flex flex-wrap gap-4 items-start">
                              {item.reuploadedArtworkFiles.map((url, i) => (
                                <div key={`reup-${i}`} className="flex flex-col gap-2 items-start">
                                  <img
                                    src={`/api/order-items/${item.id}/artwork/${i}?type=reuploaded&t=${Date.now()}`}
                                    alt={`Reuploaded Artwork ${i + 1}`}
                                    className="max-w-[200px] rounded-md border border-gray-200 ring-2 ring-yellow-400"
                                  />
                                  <a
                                    href={`/api/order-items/${item.id}/artwork/${i}?type=reuploaded&download=1`}
                                    download
                                    className="inline-flex items-center px-2.5 py-1 rounded-md bg-[#29b6f6] text-white text-xs font-semibold hover:bg-[#1e8fc4]"
                                  >
                                    Download file
                                  </a>
                                  <button
                                    type="button"
                                    disabled={updatingArtworkItemId === item.id}
                                    onClick={() => handleDeleteArtwork(item.id, url, 'reuploaded_artwork_json')}
                                    className="text-xs font-semibold text-red-600 hover:text-red-800 disabled:opacity-60"
                                  >
                                    Delete file
                                  </button>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* 3. Admin Replacement Artwork */}
                        <div className="pt-4 border-t border-gray-200">
                          <div className="text-xs font-semibold text-gray-500 uppercase mb-3">Admin Replacement Artwork</div>
                          {item.replacementArtworkFiles?.length > 0 ? (
                            <div className="flex flex-wrap gap-4 items-start mb-4">
                              {item.replacementArtworkFiles.map((url, i) => (
                                <div key={`repl-${i}`} className="flex flex-col gap-2 items-start">
                                  <img
                                    src={`/api/order-items/${item.id}/artwork/${i}?type=replacement&t=${Date.now()}`}
                                    alt={`Replacement Artwork ${i + 1}`}
                                    className="max-w-[200px] rounded-md border border-gray-200 ring-2 ring-green-500"
                                  />
                                  <a
                                    href={`/api/order-items/${item.id}/artwork/${i}?type=replacement&download=1`}
                                    download
                                    className="inline-flex items-center px-2.5 py-1 rounded-md bg-[#29b6f6] text-white text-xs font-semibold hover:bg-[#1e8fc4]"
                                  >
                                    Download file
                                  </a>
                                  <button
                                    type="button"
                                    disabled={updatingArtworkItemId === item.id}
                                    onClick={() => handleDeleteArtwork(item.id, url, 'replacement_artwork_json')}
                                    className="text-xs font-semibold text-red-600 hover:text-red-800 disabled:opacity-60"
                                  >
                                    Delete file
                                  </button>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="text-xs text-gray-500 mb-4">No replacement artwork uploaded.</div>
                          )}
                          {uploadSuccessMsg && updatingArtworkItemId !== item.id && (
                            <div className="text-sm font-semibold text-green-600 mb-3 bg-green-50 p-2 rounded border border-green-200">
                              ✓ {uploadSuccessMsg}
                            </div>
                          )}
                          <label className="inline-flex items-center gap-2 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 cursor-pointer hover:bg-gray-100 shadow-sm">
                            <span>
                              {updatingArtworkItemId === item.id ? 'Uploading...' : 'Upload Replacement Artwork'}
                            </span>
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              disabled={updatingArtworkItemId === item.id}
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                if (file) await handleUploadArtwork(item.id, file);
                                if (e.target) e.target.value = '';
                              }}
                            />
                          </label>
                        </div>
                      </div>
                    </td>
                  </tr>
                  {(item.requirementFiles?.length > 0 || item.requirementStatus !== 'none') && (
                    <tr>
                      <td className="px-6 pb-4 pt-0" colSpan={4}>
                        <div className="rounded-lg border border-gray-200 bg-gray-50 p-4 text-sm space-y-3">
                          <div className="flex items-center justify-between gap-3 flex-wrap">
                            <div>
                              <div className="text-xs font-semibold text-gray-500 uppercase">
                                Requirements File (PDF/TXT)
                              </div>
                              <div className="text-xs text-gray-500">
                                Status: <span className="font-semibold text-gray-700">{item.requirementStatus || 'none'}</span>
                              </div>
                            </div>
                            {item.id && (
                              <div className="flex items-center gap-2">
                                <select
                                  className="text-xs border border-gray-300 rounded-md px-2 py-1 bg-white"
                                  value={item.requirementStatus || 'none'}
                                  onChange={async (e) => {
                                    const next = e.target.value;
                                    const res = await fetch(`/api/admin/order-items/${item.id}/requirements`, {
                                      method: 'PATCH',
                                      headers: { 'Content-Type': 'application/json' },
                                      body: JSON.stringify({ status: next, notes: item.requirementReviewNotes || '' }),
                                    });
                                    if (res.ok) {
                                      setItems((prev) => prev.map((it) => it.id === item.id ? { ...it, requirementStatus: next } : it));
                                    }
                                  }}
                                >
                                  <option value="none">None</option>
                                  <option value="pending">Pending</option>
                                  <option value="approved">Approved</option>
                                  <option value="rejected">Rejected</option>
                                </select>
                              </div>
                            )}
                          </div>

                          {item.requirementFiles?.length > 0 ? (
                            <ul className="list-disc pl-5 space-y-1">
                              {item.requirementFiles.map((url, i) => (
                                <li key={i}>
                                  <a
                                    href={url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-[#29b6f6] hover:underline break-all"
                                  >
                                    File {i + 1}
                                  </a>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <div className="text-xs text-gray-500">No requirements file uploaded.</div>
                          )}

                          <div>
                            <div className="text-xs font-semibold text-gray-500 uppercase mb-1">Review Notes</div>
                            <textarea
                              rows={2}
                              className="w-full border border-gray-300 rounded-md px-3 py-2 text-xs"
                              value={item.requirementReviewNotes || ''}
                              onChange={(e) => {
                                const v = e.target.value;
                                setItems((prev) => prev.map((it) => it.id === item.id ? { ...it, requirementReviewNotes: v } : it));
                              }}
                              onBlur={async (e) => {
                                if (!item.id) return;
                                const res = await fetch(`/api/admin/order-items/${item.id}/requirements`, {
                                  method: 'PATCH',
                                  headers: { 'Content-Type': 'application/json' },
                                  body: JSON.stringify({ status: item.requirementStatus || 'none', notes: e.target.value }),
                                });
                                // ignore failure silently; admin can retry
                                await res.json().catch(() => ({}));
                              }}
                              placeholder="Optional notes to customer (e.g., please re-upload with bleed)."
                            />
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                  {item.customization && (
                    <tr>
                      <td className="px-6 pb-4 pt-0" colSpan={4}>
                        <div className="bg-gray-50 rounded-lg p-4 text-sm">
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
                              <div className="mb-3">
                                <div className="text-xs font-semibold text-gray-500 uppercase mb-1">Customizations</div>
                                <ul className="text-gray-700 space-y-0.5">
                                  {entries.map(([k, v]) => (
                                    <li key={k}>
                                      <span className="font-medium capitalize">{k.replace(/([A-Z])/g, ' $1').trim()}:</span>{' '}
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
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            );
                          })()}
                          {item.customization.lineItems && item.customization.lineItems.length > 0 && (
                            <div>
                              <div className="text-xs font-semibold text-gray-500 uppercase mb-1">Quote Breakdown</div>
                              <ul className="text-gray-600 space-y-0.5">
                                {item.customization.lineItems.map((line, i) => (
                                  <li key={i} className="flex justify-between">
                                    <span>{line.label}</span>
                                    <span>${Number(line.amount || 0).toFixed(2)}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                          {/* Custom Size Note */}
                          {item.customSizeNote && (
                            <div className="mt-3 p-2 bg-amber-50 border border-amber-200 rounded text-xs">
                              <span className="font-semibold text-amber-700">📐 Custom Size Note:</span>{' '}
                              <span className="text-amber-900">{item.customSizeNote}</span>
                            </div>
                          )}
                          {/* Split Group Badge */}
                          {item.customization.splitGroupId && (
                            <div className="mt-2 text-xs text-indigo-600">
                              <span className="inline-flex items-center gap-1 bg-indigo-50 border border-indigo-200 rounded px-2 py-0.5">
                                🔗 Split Group: {item.customization.splitSizeLabel || 'Size variant'}
                              </span>
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              ))}
            </tbody>
          </table>
          {/* Internal Notes */}
          <div className="border-t bg-gray-50 px-6 py-4 space-y-2 text-sm">
            <div>
              <span className="text-gray-600 block mb-1">Internal Notes</span>
              <textarea
                rows={3}
                className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm"
                defaultValue={order.internalNotes || ''}
                onBlur={(e) =>
                  handleUpdate({ internalNotes: e.target.value || null })
                }
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
