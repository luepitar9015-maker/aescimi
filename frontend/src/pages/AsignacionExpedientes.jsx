import QuickExpedientePermissionsModal from '../components/QuickExpedientePermissionsModal';

export default function AsignacionExpedientes() {
    return (
        <div className="w-full min-w-0">
            <QuickExpedientePermissionsModal isOpen={true} embedded={true} />
        </div>
    );
}
