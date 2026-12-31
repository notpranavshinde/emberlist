import { useState } from "react";
import { useNavigate } from "react-router";
import { ConfirmDialog } from "../../shared/ui/ConfirmDialog";
import { TextInputDialog } from "../../shared/ui/TextInputDialog";
import type { Project } from "../../types/sync";
import { useProjectActions } from "./projectActions";

export type ProjectDialog =
  | { type: "add-section" }
  | { type: "rename-project" }
  | { type: "delete-project" }
  | { type: "rename-section"; id: string; name: string }
  | { type: "delete-section"; id: string; name: string };

function NameDialog({
  initialValue,
  onClose,
  onSubmitName,
  ...dialogProps
}: {
  title: string;
  description: string;
  label: string;
  submitLabel: string;
  initialValue: string;
  onClose: () => void;
  onSubmitName: (name: string) => void;
}) {
  const [value, setValue] = useState(initialValue);

  return (
    <TextInputDialog
      {...dialogProps}
      value={value}
      onChange={setValue}
      onClose={onClose}
      onSubmit={(nextValue) => {
        const name = nextValue.trim();
        if (!name) return;
        onSubmitName(name);
        onClose();
      }}
    />
  );
}

export function ProjectDialogs({
  project,
  dialog,
  onClose,
}: {
  project: Project;
  dialog: ProjectDialog | null;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const {
    createSection,
    updateProject,
    deleteProject,
    updateSection,
    deleteSection,
  } = useProjectActions();
  if (!dialog) return null;

  switch (dialog.type) {
    case "add-section":
      return (
        <NameDialog
          title="Add section"
          description="Create a section for this project."
          label="Section name"
          submitLabel="Create section"
          initialValue=""
          onClose={onClose}
          onSubmitName={(name) => void createSection(project.id, name)}
        />
      );
    case "rename-project":
      return (
        <NameDialog
          title="Rename project"
          description="Choose the new name for this project."
          label="Project name"
          submitLabel="Save project"
          initialValue={project.name}
          onClose={onClose}
          onSubmitName={(name) =>
            void updateProject(project.id, (current) => ({ ...current, name }))
          }
        />
      );
    case "delete-project":
      return (
        <ConfirmDialog
          title="Delete project"
          description={`Delete "${project.name}" and tombstone its tasks and sections? This will sync to Android.`}
          confirmLabel="Delete project"
          tone="destructive"
          onClose={onClose}
          onConfirm={() => {
            void deleteProject(project.id);
            onClose();
            navigate("/today");
          }}
        />
      );
    case "rename-section":
      return (
        <NameDialog
          title="Rename section"
          description="Update the section name for this project."
          label="Section name"
          submitLabel="Save section"
          initialValue={dialog.name}
          onClose={onClose}
          onSubmitName={(name) =>
            void updateSection(dialog.id, (current) => ({ ...current, name }))
          }
        />
      );
    case "delete-section":
      return (
        <ConfirmDialog
          title="Delete section"
          description={`Delete section "${dialog.name}"? Tasks will move out of the section.`}
          confirmLabel="Delete section"
          tone="destructive"
          onClose={onClose}
          onConfirm={() => {
            void deleteSection(dialog.id);
            onClose();
          }}
        />
      );
  }
}
