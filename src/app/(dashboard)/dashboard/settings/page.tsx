"use client";

import { useState, useEffect } from "react";
import { KycPanel } from "@/components/dashboard/KycPanel";
import { countryOptions } from "@/data/countries";
import { cn } from "@/lib/utils";
import { supabase } from "@/lib/supabase";
import { User, Lock } from "lucide-react";
import { Notice, PageTitle, Panel, PanelHead, SelectChevron, Spinner, btn, field, fieldLabel, segment, selectField } from "@/components/dashboard/glass";

export default function SettingsPage() {
  const [activeTab, setActiveTab] = useState<'profile' | 'security'>('profile');

  const [formData, setFormData] = useState({
    title: "",
    firstName: "",
    lastName: "",
    dob: "",
    email: "",
    phoneNumber: "",
    timezone: "",
    street: "",
    city: "",
    postalCode: "",
    country: "",
    kycStatus: "",
  });

  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [message, setMessage] = useState("");

  // Security tab state
  const [canSetFirstPassword, setCanSetFirstPassword] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [securityLoading, setSecurityLoading] = useState(false);
  const [securityMessage, setSecurityMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Load the logged-in user's profile on mount
  useEffect(() => {
    async function loadProfile() {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session?.access_token) return;

        const [res, passwordStatus] = await Promise.all([
          fetch("/api/user/settings", {
            headers: { Authorization: `Bearer ${session.access_token}` },
          }),
          supabase.rpc("can_set_first_google_password"),
        ]);
        setCanSetFirstPassword(passwordStatus.data === true);

        if (res.ok) {
          const { profile } = await res.json();
          setFormData({
            title: profile.title || "",
            firstName: profile.firstName || "",
            lastName: profile.lastName || "",
            dob: profile.dob || "",
            email: profile.email || "",
            phoneNumber: profile.phoneNumber || "",
            timezone: profile.timezone || "",
            street: profile.street || "",
            city: profile.city || "",
            postalCode: profile.postalCode || "",
            country: profile.country || "",
            kycStatus: profile.kycStatus || "",
          });
        }
      } catch (err) {
        console.error("Failed to load profile", err);
      } finally {
        setIsLoading(false);
      }
    }
    loadProfile();
  }, []);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleSubmit = async () => {
    setIsSubmitting(true);
    setMessage("");
    try {
      const { data: { session } } = await supabase.auth.getSession();
      
      const res = await fetch("/api/user/settings", {
        method: "POST",
        headers: { 
          "Content-Type": "application/json",
          ...(session?.access_token && { "Authorization": `Bearer ${session.access_token}` })
        },
        body: JSON.stringify(formData),
      });
      const data = await res.json();
      if (res.ok) {
        setMessage("Profile updated successfully!");
      } else {
        setMessage(data.error || "Failed to update profile");
      }
    } catch {
      setMessage("An error occurred");
    }
    setIsSubmitting(false);
  };

  const handlePasswordChange = async () => {
    setSecurityMessage(null);

    if ((!canSetFirstPassword && !currentPassword) || !newPassword || !confirmPassword) {
      setSecurityMessage({ type: 'error', text: 'Please fill in all fields.' });
      return;
    }
    if (newPassword.length < 8) {
      setSecurityMessage({ type: 'error', text: 'New password must be at least 8 characters.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setSecurityMessage({ type: 'error', text: 'New passwords do not match.' });
      return;
    }

    setSecurityLoading(true);
    try {
      if (!canSetFirstPassword) {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user?.email) {
          setSecurityMessage({ type: "error", text: "Please sign in again." });
          return;
        }

        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: user.email,
          password: currentPassword,
        });
        if (signInError) {
          setSecurityMessage({
            type: "error",
            text: signInError.code === "invalid_credentials" ? "Current password is incorrect." : signInError.message,
          });
          return;
        }
      }

      const { error: updateError } = await supabase.auth.updateUser({
        password: newPassword,
        ...(canSetFirstPassword ? {} : { current_password: currentPassword }),
      });

      if (updateError) {
        setSecurityMessage({ type: 'error', text: updateError.message });
      } else {
        // A new password must lock out every other phone and browser still signed in with the old one;
        // Supabase keeps their sessions alive otherwise. This device stays signed in.
        const { error: othersError } = await supabase.auth.signOut({ scope: "others" });
        const saved = canSetFirstPassword ? "Password set. You can now sign in with your email and password." : "Password updated.";
        setSecurityMessage({
          type: "success",
          text: othersError
            ? `${saved} Other devices could not be signed out, so log out to sign out everywhere.`
            : `${saved} All your other devices have been signed out.`,
        });
        setCanSetFirstPassword(false);
        setCurrentPassword("");
        setNewPassword("");
        setConfirmPassword("");
      }
    } catch {
      setSecurityMessage({ type: 'error', text: 'An unexpected error occurred.' });
    } finally {
      setSecurityLoading(false);
    }
  };

  if (isLoading) {
    return (
      <div className="max-w-4xl mx-auto flex items-center justify-center py-24">
        <Spinner className="h-6 w-6" />
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto">
      {/* Tab Bar */}
      <div className="mb-8">
        <div className={segment.wrap}>
          <button
            type="button"
            onClick={() => setActiveTab('profile')}
            className={cn(segment.item(activeTab === 'profile'), "px-5 py-2 text-[14px]")}
          >
            <User className="w-4 h-4" />
            Profile
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('security')}
            className={cn(segment.item(activeTab === 'security'), "px-5 py-2 text-[14px]")}
          >
            <Lock className="w-4 h-4" />
            Security
          </button>
        </div>
      </div>

      {/* Profile Tab */}
      {activeTab === 'profile' && (
        <>
          <PageTitle lead="Profile" fade="Details" />

          <div className="space-y-6">
            {/* Personal Information */}
            <Panel>
              <PanelHead title="Personal Information" sub="Update your personal details and contact information." />

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5 p-5 sm:p-6 lg:p-8">
                <div>
                  <label className={fieldLabel}>Title</label>
                  <div className="relative">
                    <select
                      name="title"
                      value={formData.title}
                      onChange={handleChange}
                      className={cn(field(), selectField)}
                    >
                      <option value="">Select...</option>
                      <option value="Mr.">Mr.</option>
                      <option value="Ms.">Ms.</option>
                      <option value="Mrs.">Mrs.</option>
                      <option value="Dr.">Dr.</option>
                    </select>
                    <SelectChevron />
                  </div>
                </div>

                <div>
                  <label className={fieldLabel}>First Name</label>
                  <input
                    type="text"
                    name="firstName"
                    value={formData.firstName}
                    onChange={handleChange}
                    placeholder="Enter your first name"
                    className={field()}
                  />
                </div>

                <div>
                  <label className={fieldLabel}>Last Name</label>
                  <input
                    type="text"
                    name="lastName"
                    value={formData.lastName}
                    onChange={handleChange}
                    placeholder="Enter your last name"
                    className={field()}
                  />
                </div>

                <div>
                  <label className={fieldLabel}>Date of Birth</label>
                  <input
                    type="date"
                    name="dob"
                    value={formData.dob}
                    onChange={handleChange}
                    className={field()}
                  />
                </div>

                <div>
                  <label className={fieldLabel}>Email Address</label>
                  <input
                    type="email"
                    name="email"
                    value={formData.email}
                    disabled
                    className={cn(field(), "bg-black/[0.03] text-[var(--g-muted-ink)]")}
                  />
                </div>

                {formData.phoneNumber && (
                  <div>
                    <label htmlFor="profile-mobile-number" className={fieldLabel}>Mobile number</label>
                    <input
                      id="profile-mobile-number"
                      type="tel"
                      value={formData.phoneNumber}
                      readOnly
                      className={cn(field(), "bg-black/[0.03] text-[var(--g-muted-ink)]")}
                    />
                  </div>
                )}

                <div>
                  <label className={fieldLabel}>Preferred Time Zone</label>
                  <div className="relative">
                    <select
                      name="timezone"
                      value={formData.timezone}
                      onChange={handleChange}
                      className={cn(field(), selectField)}
                    >
                      <option value="">Select timezone...</option>
                      <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
                      <option value="Europe/London">Europe/London (GMT)</option>
                      <option value="America/New_York">America/New_York (EST)</option>
                      <option value="America/Chicago">America/Chicago (CST)</option>
                      <option value="America/Los_Angeles">America/Los_Angeles (PST)</option>
                      <option value="Asia/Dubai">Asia/Dubai (GST)</option>
                      <option value="Asia/Singapore">Asia/Singapore (SGT)</option>
                      <option value="Europe/Berlin">Europe/Berlin (CET)</option>
                    </select>
                    <SelectChevron />
                  </div>
                </div>
              </div>
            </Panel>

            {/* Address Information */}
            <Panel>
              <PanelHead title="Address Information" sub="Your residential address for verification and billing purposes." />

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5 p-5 sm:p-6 lg:p-8">
                <div className="md:col-span-2">
                  <label className={fieldLabel}>Street Address</label>
                  <input
                    type="text"
                    name="street"
                    value={formData.street}
                    onChange={handleChange}
                    placeholder="Enter your street address"
                    className={field()}
                  />
                </div>

                <div>
                  <label className={fieldLabel}>City</label>
                  <input
                    type="text"
                    name="city"
                    value={formData.city}
                    onChange={handleChange}
                    placeholder="Enter your city"
                    className={field()}
                  />
                </div>

                <div>
                  <label className={fieldLabel}>Postal Code</label>
                  <input
                    type="text"
                    name="postalCode"
                    value={formData.postalCode}
                    onChange={handleChange}
                    placeholder="Enter postal code"
                    className={field()}
                  />
                </div>

                <div>
                  <label htmlFor="profile-country" className={fieldLabel}>Country</label>
                  <div className="relative">
                    <select
                      id="profile-country"
                      name="country"
                      autoComplete="country-name"
                      value={formData.country}
                      onChange={handleChange}
                      className={cn(field(), selectField)}
                    >
                      <option value="">Select country...</option>
                      {formData.country && !countryOptions.some(({ value }) => value === formData.country) && (
                        <option value={formData.country}>{formData.country}</option>
                      )}
                      {countryOptions.map(({ label, value }) => <option key={value} value={value}>{label}</option>)}
                    </select>
                    <SelectChevron />
                  </div>
                </div>
              </div>
            </Panel>

            {/* Identity verification: documents upload to private storage */}
            <KycPanel status={formData.kycStatus} onSubmitted={() => setFormData({ ...formData, kycStatus: "pending" })} />

            <div className="flex flex-wrap items-center justify-end gap-4 pt-2">
              {message && <span className={cn("text-[13px] font-medium", message.includes("success") ? "text-[var(--g-emerald)]" : "text-red-600")}>{message}</span>}
              <button
                onClick={handleSubmit}
                disabled={isSubmitting}
                className={btn.lime}
              >
                {isSubmitting ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </div>
        </>
      )}

      {/* Security Tab */}
      {activeTab === 'security' && (
        <>
          <PageTitle lead="Login &" fade="Security" lede="Manage your password" />

          <div className="space-y-6">
            <Panel>
              <PanelHead
                title={canSetFirstPassword ? "Set Password" : "Change Password"}
                sub={canSetFirstPassword ? "Add email and password as a sign-in option." : "Update your password to keep your account secure."}
              />

              <div className="p-5 sm:p-6 lg:p-8">
                <div className="max-w-md space-y-5">
                  {!canSetFirstPassword && (
                    <div>
                      <label htmlFor="current-password" className={fieldLabel}>Current Password</label>
                      <input
                        id="current-password"
                        type="password"
                        autoComplete="current-password"
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        placeholder="Enter your current password"
                        className={field()}
                      />
                    </div>
                  )}

                  <div>
                    <label className={fieldLabel}>New Password</label>
                    <input
                      type="password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Minimum 8 characters"
                      className={field()}
                    />
                  </div>

                  <div>
                    <label className={fieldLabel}>Confirm New Password</label>
                    <input
                      type="password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter your new password"
                      className={field()}
                    />
                  </div>
                </div>

                {securityMessage && (
                  <Notice tone={securityMessage.type === 'success' ? "emerald" : "red"} className="mt-6 font-medium">
                    {securityMessage.text}
                  </Notice>
                )}

                <div className="mt-6 flex justify-end">
                  <button
                    onClick={handlePasswordChange}
                    disabled={securityLoading}
                    className={btn.lime}
                  >
                    {securityLoading ? "Saving..." : canSetFirstPassword ? "Set Password" : "Update Password"}
                  </button>
                </div>
              </div>
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}
